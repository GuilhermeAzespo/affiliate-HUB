import * as cheerio from 'cheerio';
import { getDefaultCache, type CacheStore } from '../../lib/cache.js';
import { expandUrl, fetchWithTimeout, isInterstitialRedirectUrl, type FetchLike } from '../../lib/http.js';
import { getLimiter } from '../../lib/limiters.js';
import { logger } from '../../lib/logger.js';
import type {
  ParsedPlatformUrl,
  PlatformAccountContext,
  PlatformAdapter,
  ProductInfo,
} from '../types.js';

const ML_CACHE_TTL_SECONDS = 6 * 60 * 60;

export interface ExtractedMlAffiliateParams {
  mattWord: string;
  mattTool: string;
  expandedUrl: string;
}

export async function extractAffiliateParams(
  sampleLink: string,
  opts: { cache?: CacheStore; fetchImpl?: FetchLike } = {},
): Promise<ExtractedMlAffiliateParams> {
  const { hops, finalUrl } = await expandUrl(sampleLink, {
    cache: opts.cache,
    fetchImpl: opts.fetchImpl,
    maxHops: 5,
  });

  // Procura matt_word e matt_tool do último salto para trás
  for (let i = hops.length - 1; i >= 0; i--) {
    const candidate = hops[i]!;
    try {
      const u = new URL(candidate);
      const mattWord = u.searchParams.get('matt_word')?.trim();
      const mattTool = u.searchParams.get('matt_tool')?.trim();
      if (mattWord && mattTool) {
        return {
          mattWord,
          mattTool,
          expandedUrl: finalUrl,
        };
      }
    } catch {
      // ignore invalid URL
    }
  }

  throw new Error(
    'Não foi possível encontrar matt_word e matt_tool neste link. Cole um link meli.la ou mercadolivre.com/sec/... gerado no Link Builder do Mercado Livre.',
  );
}

function parseBrazilianPriceText(raw: string): number | null {
  const cleaned = raw
    .replace(/[^\d.,]/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function isAntiBotChallenge(status: number, html: string): boolean {
  if (status === 403 || status === 429) return true;
  const lower = html.toLowerCase();
  return (
    lower.includes('captcha') ||
    lower.includes('cf-challenge') ||
    lower.includes('security check') ||
    lower.includes('account-verification') ||
    (lower.includes('suspicious') && !lower.includes('application/ld+json'))
  );
}

export function parseMlProductHtml(
  html: string,
  externalId: string,
  canonicalUrl: string,
): ProductInfo | null {
  const $ = cheerio.load(html);

  let ldTitle: string | undefined;
  let ldImage: string | undefined;
  let ldPrice: number | undefined;

  $('script[type="application/ld+json"]').each((_, el) => {
    if (ldTitle && ldPrice) return;
    try {
      const raw = JSON.parse($(el).text()) as unknown;
      const nodes = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as { '@graph'?: unknown[] })['@graph'])
          ? (raw as { '@graph': unknown[] })['@graph']
          : [raw];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const obj = node as {
          '@type'?: string;
          name?: string;
          image?: string | string[];
          offers?: { price?: string | number } | Array<{ price?: string | number }>;
        };
        if (obj['@type'] === 'Product') {
          ldTitle = obj.name?.trim();
          ldImage = Array.isArray(obj.image) ? obj.image[0] : obj.image;
          const offer = Array.isArray(obj.offers) ? obj.offers[0] : obj.offers;
          if (offer?.price != null) {
            const p = parseFloat(String(offer.price));
            if (Number.isFinite(p) && p > 0) ldPrice = p;
          }
          break;
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  });

  const ogTitleRaw = $('meta[property="og:title"]').attr('content')?.trim();
  const ogTitleClean = ogTitleRaw
    ?.replace(/\s*[-|]\s*Mercado\s*Livr?e.*$/i, '')
    .trim();
  const ogImage =
    $('meta[property="og:image"]').attr('content')?.trim() ||
    $('meta[name="twitter:image"]').attr('content')?.trim() ||
    $('.ui-pdp-gallery__figure__image').first().attr('data-zoom')?.trim() ||
    $('.ui-pdp-gallery__figure__image').first().attr('src')?.trim() ||
    null;
  const title = ldTitle || ogTitleClean;
  const imageUrl = ldImage || ogImage || null;

  let price = ldPrice ?? 0;
  if (!price) {
    const metaPrice = $('meta[itemprop="price"]').attr('content');
    if (metaPrice) {
      const p = parseFloat(metaPrice);
      if (Number.isFinite(p) && p > 0) price = p;
    }
  }
  if (!price) {
    const pdpEl = $('.ui-pdp-price__second-line .andes-money-amount')
      .not('.andes-money-amount--previous')
      .first();
    const frac = pdpEl.find('.andes-money-amount__fraction').first().text();
    const cents = pdpEl.find('.andes-money-amount__cents').first().text();
    if (frac) {
      const parsed = parseBrazilianPriceText(cents ? `${frac},${cents}` : frac);
      if (parsed) price = parsed;
    }
  }
  if (!price && ogTitleRaw) {
    const ogPriceMatch = ogTitleRaw.match(/R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i);
    if (ogPriceMatch?.[1]) {
      const parsed = parseBrazilianPriceText(ogPriceMatch[1]);
      if (parsed) price = parsed;
    }
  }

  let originalPrice: number | null = null;
  const stateMatch = html.match(/"original_price"\s*:\s*(\d+(?:\.\d+)?)/);
  if (stateMatch?.[1]) {
    const op = parseFloat(stateMatch[1]);
    if (Number.isFinite(op) && op > price) {
      originalPrice = op;
    }
  }
  if (!originalPrice) {
    const prevEl = $('.andes-money-amount--previous .andes-money-amount__fraction').first().text();
    const prevCents = $('.andes-money-amount--previous .andes-money-amount__cents').first().text();
    if (prevEl) {
      const combined = prevCents ? `${prevEl},${prevCents}` : prevEl;
      const op = parseBrazilianPriceText(combined);
      if (op && op > price) {
        originalPrice = op;
      }
    }
  }

  if (!title) return null;

  const platformDiscount =
    originalPrice && price > 0 && originalPrice > price
      ? Math.round((1 - price / originalPrice) * 100)
      : null;

  return {
    platform: 'mercadolivre',
    externalId,
    title,
    imageUrl,
    canonicalUrl,
    price,
    originalPrice,
    platformDiscount,
    shopName: 'Mercado Livre',
  };
}

const RESERVED_ML_SEGMENTS = new Set([
  'gz',
  'up',
  'p',
  'sec',
  'login',
  'account-verification',
  'registration',
  'security',
]);

function titleFromMlSlug(canonicalUrl: string): string {
  try {
    const u = new URL(canonicalUrl);
    const parts = u.pathname.split('/').filter(Boolean);
    const slugPart = parts.find(
      (p) =>
        !/^MLBU?-?\d+$/i.test(p) &&
        !RESERVED_ML_SEGMENTS.has(p.toLowerCase()),
    );
    if (slugPart) {
      return decodeURIComponent(slugPart)
        .replace(/^MLB-\d+-/i, '')
        .replace(/-/g, ' ')
        .trim();
    }
  } catch {
    // ignore
  }
  return 'Produto Mercado Livre';
}

export const mercadoLivreAdapter: PlatformAdapter = {
  id: 'mercadolivre',

  matchUrl(rawUrl: string): boolean {
    try {
      const u = new URL(rawUrl);
      const host = u.hostname.toLowerCase();
      return (
        host === 'meli.la' ||
        host.endsWith('.meli.la') ||
        host === 'mercadolivre.com.br' ||
        host.endsWith('.mercadolivre.com.br') ||
        host === 'mercadolibre.com' ||
        host.endsWith('.mercadolibre.com')
      );
    } catch {
      return false;
    }
  },

  parseUrl(rawUrl: string): ParsedPlatformUrl | null {
    try {
      const u = new URL(rawUrl);
      const host = u.hostname.toLowerCase();
      if (!host.includes('mercadolivre.com.br') && !host.includes('mercadolibre.com')) {
        return null;
      }

      if (isInterstitialRedirectUrl(rawUrl) || u.pathname.toLowerCase().startsWith('/sec/')) {
        const goParam = u.searchParams.get('go') ?? u.searchParams.get('redirect');
        if (goParam && /^https?:\/\//i.test(goParam) && goParam !== rawUrl) {
          return this.parseUrl(goParam);
        }
        return null;
      }

      const pdpSource = `${u.searchParams.get('pdp_filters') ?? ''} ${u.hash}`;
      const filterMatch = pdpSource.match(/(?:item_id:|wid=)(MLB\d+)/i);
      const filterItemId = filterMatch?.[1]?.toUpperCase();

      const upMatch = u.pathname.match(/\/up\/(MLBU\d+)/i);
      if (upMatch?.[1]) {
        const upId = upMatch[1].toUpperCase();
        const canonical = new URL(`${u.origin}/up/${upId}`);
        if (filterItemId) {
          canonical.searchParams.set('pdp_filters', `item_id:${filterItemId}`);
        }
        return {
          externalId: filterItemId ?? upId,
          canonicalUrl: canonical.toString(),
          ...(filterItemId ? { extra: { upId, itemId: filterItemId } } : { extra: { upId } }),
        };
      }

      const pMatch = u.pathname.match(/\/p\/(MLB\d+)/i);
      if (pMatch?.[1]) {
        const externalId = pMatch[1].toUpperCase();
        const canonical = new URL(`${u.origin}${u.pathname}`);
        if (filterItemId) {
          canonical.searchParams.set('pdp_filters', `item_id:${filterItemId}`);
        }
        return {
          externalId,
          canonicalUrl: canonical.toString(),
        };
      }

      const pathItemMatch = u.pathname.match(/MLB-?(\d+)/i);
      if (pathItemMatch?.[1]) {
        return {
          externalId: `MLB${pathItemMatch[1]}`,
          canonicalUrl: `${u.origin}${u.pathname}`,
        };
      }

      const queryMatch = `${u.search}${u.hash}`.match(/MLB-?(\d+)/i);
      if (queryMatch?.[1]) {
        return {
          externalId: `MLB${queryMatch[1]}`,
          canonicalUrl: `https://produto.mercadolivre.com.br/MLB-${queryMatch[1]}`,
        };
      }

      return null;
    } catch {
      return null;
    }
  },

  async resolveProduct(ctx: PlatformAccountContext, rawUrl: string): Promise<ProductInfo | null> {
    const parsed = this.parseUrl(rawUrl);
    if (!parsed) return null;

    const cache = ctx.cache ?? getDefaultCache();
    const cacheKey = `ahub:ml:prod:${parsed.externalId}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as ProductInfo;
      } catch {
        // ignore invalid cache
      }
    }

    const doFetchUrl = (targetUrl: string) =>
      fetchWithTimeout(targetUrl, {
        fetchImpl: ctx.fetchImpl,
        redirect: 'manual',
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9',
        },
      });

    let res: Response;
    try {
      res = ctx.skipRateLimit
        ? await doFetchUrl(parsed.canonicalUrl)
        : await getLimiter('mercadolivre').schedule(() => doFetchUrl(parsed.canonicalUrl));

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (!location) {
          return {
            platform: 'mercadolivre',
            externalId: parsed.externalId,
            title: titleFromMlSlug(parsed.canonicalUrl),
            canonicalUrl: parsed.canonicalUrl,
            price: 0,
            shopName: 'Mercado Livre',
            extra: { partial: true },
          };
        }
        const nextUrl = new URL(location, parsed.canonicalUrl).toString();
        if (isInterstitialRedirectUrl(nextUrl)) {
          logger.warn(
            { status: res.status, externalId: parsed.externalId, location: nextUrl },
            '[ML] Redirecionado para verificação/login — parando sem retry e retornando info parcial',
          );
          return {
            platform: 'mercadolivre',
            externalId: parsed.externalId,
            title: titleFromMlSlug(parsed.canonicalUrl),
            canonicalUrl: parsed.canonicalUrl,
            price: 0,
            shopName: 'Mercado Livre',
            extra: { partial: true, blocked: true },
          };
        }
        res = ctx.skipRateLimit
          ? await doFetchUrl(nextUrl)
          : await getLimiter('mercadolivre').schedule(() => doFetchUrl(nextUrl));
      }
    } catch (err) {
      logger.warn({ err, url: parsed.canonicalUrl }, '[ML] Erro ao buscar página de produto');
      return {
        platform: 'mercadolivre',
        externalId: parsed.externalId,
        title: titleFromMlSlug(parsed.canonicalUrl),
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Mercado Livre',
        extra: { partial: true },
      };
    }

    const html = await res.text();
    if (isAntiBotChallenge(res.status, html)) {
      logger.warn(
        { status: res.status, externalId: parsed.externalId },
        '[ML] Página bloqueada/desafio anti-bot — parando sem retry e retornando info parcial',
      );
      return {
        platform: 'mercadolivre',
        externalId: parsed.externalId,
        title: titleFromMlSlug(parsed.canonicalUrl),
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Mercado Livre',
        extra: { partial: true, blocked: true },
      };
    }

    if (!res.ok) {
      return {
        platform: 'mercadolivre',
        externalId: parsed.externalId,
        title: titleFromMlSlug(parsed.canonicalUrl),
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Mercado Livre',
        extra: { partial: true, status: res.status },
      };
    }

    const product = parseMlProductHtml(html, parsed.externalId, parsed.canonicalUrl);
    if (!product) {
      return {
        platform: 'mercadolivre',
        externalId: parsed.externalId,
        title: titleFromMlSlug(parsed.canonicalUrl),
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Mercado Livre',
        extra: { partial: true },
      };
    }

    if (product.price > 0) {
      await cache.set(cacheKey, JSON.stringify(product), ML_CACHE_TTL_SECONDS);
    }
    return product;
  },

  async buildAffiliateLink(
    ctx: PlatformAccountContext,
    canonicalUrl: string,
  ): Promise<string> {
    const mattWord = String(ctx.config.mattWord ?? ctx.credentials.mattWord ?? '').trim();
    const mattTool = String(ctx.config.mattTool ?? ctx.credentials.mattTool ?? '').trim();

    if (!mattWord || !mattTool) {
      throw new Error(
        'Parâmetros mattWord/mattTool do Mercado Livre não configurados. Cole um link meli.la gerado por você na aba Plataformas.',
      );
    }

    const clean = new URL(canonicalUrl);
    const pdpFilters = clean.searchParams.get('pdp_filters');
    clean.search = '';
    clean.hash = '';
    if (pdpFilters) {
      clean.searchParams.set('pdp_filters', pdpFilters);
    }
    clean.searchParams.set('matt_word', mattWord);
    clean.searchParams.set('matt_tool', mattTool);
    return clean.toString();
  },

  async healthCheck(ctx: PlatformAccountContext): Promise<{ ok: boolean; message: string }> {
    const mattWord = String(ctx.config.mattWord ?? ctx.credentials.mattWord ?? '').trim();
    const mattTool = String(ctx.config.mattTool ?? ctx.credentials.mattTool ?? '').trim();

    if (!mattWord || !mattTool) {
      return {
        ok: false,
        message: 'Cole um link meli.la gerado por você para extrair matt_word e matt_tool',
      };
    }
    return {
      ok: true,
      message: `Mercado Livre configurado (matt_word=${mattWord}, matt_tool=${mattTool})`,
    };
  },
};
