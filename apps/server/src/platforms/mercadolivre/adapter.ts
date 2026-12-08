import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { getDefaultCache, type CacheStore } from '../../lib/cache.js';
import {
  expandUrl,
  fetchWithTimeout,
  isInterstitialRedirectUrl,
  type FetchLike,
} from '../../lib/http.js';
import { getLimiter } from '../../lib/limiters.js';
import { logger } from '../../lib/logger.js';
import type {
  ParsedPlatformUrl,
  PlatformAccountContext,
  PlatformAdapter,
  ProductInfo,
  SearchRuleInput,
} from '../types.js';
import {
  getCatalogProduct,
  getItemSalePrice,
  getItems,
  getMe,
  mapMlCatalogToProduct,
  mapMlItemToProduct,
  mapMlSearchResultToProduct,
  MlApiError,
  searchCatalogProducts,
  searchSiteItems,
} from './api.js';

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

function findFeaturedPolycard(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFeaturedPolycard(item);
      if (found) return found;
    }
    return null;
  }

  const obj = node as Record<string, unknown>;
  if (obj.id === 'card-featured') {
    const recData = obj.recommendation_data as Record<string, unknown> | undefined;
    const recInfo = recData?.recommendation_info as Record<string, unknown> | undefined;
    const polycards = recInfo?.polycards;
    if (Array.isArray(polycards) && polycards[0] && typeof polycards[0] === 'object') {
      return polycards[0] as Record<string, unknown>;
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      const found = findFeaturedPolycard(val);
      if (found) return found;
    }
  }
  return null;
}

export function parseMlSocialHtml(html: string): ProductInfo | null {
  const $ = cheerio.load(html);
  const rawCtx = $('#__NORDIC_RENDERING_CTX__').text().trim();

  if (rawCtx) {
    try {
      const jsonText = rawCtx.replace(/^_n\.ctx\.r\s*=\s*/, '').replace(/;\s*$/, '');
      const parsedCtx = JSON.parse(jsonText) as unknown;
      const polycard = findFeaturedPolycard(parsedCtx);
      if (polycard) {
        const meta = (polycard.metadata ?? {}) as Record<string, unknown>;
        const rawHostPath = typeof meta.url === 'string' ? meta.url.trim() : '';
        const rawParams = typeof meta.url_params === 'string' ? meta.url_params.trim() : '';

        if (rawHostPath) {
          const baseWithScheme = /^https?:\/\//i.test(rawHostPath)
            ? rawHostPath
            : `https://${rawHostPath.replace(/^\/+/, '')}`;
          const queryPart = rawParams
            ? rawParams.startsWith('?')
              ? rawParams
              : `?${rawParams}`
            : '';
          const parsedUrl = mercadoLivreAdapter.parseUrl(`${baseWithScheme}${queryPart}`);

          if (parsedUrl && !parsedUrl.extra?.isSocialProfile) {
            const components = Array.isArray(polycard.components)
              ? (polycard.components as Array<Record<string, unknown>>)
              : [];
            const titleComp = components.find((c) => c.type === 'title');
            const titleObj = titleComp?.title as Record<string, unknown> | undefined;
            const title =
              (typeof titleObj?.text === 'string' && titleObj.text.trim()) ||
              titleFromMlSlug(parsedUrl.canonicalUrl);

            const priceComp = components.find((c) => c.type === 'price');
            const priceObj = priceComp?.price as Record<string, unknown> | undefined;
            const currentObj = priceObj?.current_price as Record<string, unknown> | undefined;
            const prevObj = priceObj?.previous_price as Record<string, unknown> | undefined;

            const signal = (meta.signal ?? {}) as Record<string, unknown>;
            const tracks = (meta.tracks ?? {}) as Record<string, unknown>;
            const tracksPrice = (tracks.price ?? {}) as Record<string, unknown>;

            const rawPrice =
              currentObj?.value ?? signal.prc ?? tracksPrice.price ?? 0;
            const parsedPrice = typeof rawPrice === 'number' ? rawPrice : Number(rawPrice);
            const price = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0;

            const rawOrig = prevObj?.value;
            const parsedOrig = typeof rawOrig === 'number' ? rawOrig : Number(rawOrig);
            const originalPrice =
              Number.isFinite(parsedOrig) && parsedOrig > price ? parsedOrig : null;

            const rawDisc = priceObj?.discount_pct ?? signal.prc_disc_pct;
            const parsedDisc = typeof rawDisc === 'number' ? rawDisc : Number(rawDisc);
            const platformDiscount =
              Number.isFinite(parsedDisc) && parsedDisc > 0
                ? Math.round(parsedDisc)
                : originalPrice && price > 0 && originalPrice > price
                  ? Math.round((1 - price / originalPrice) * 100)
                  : null;

            const picturesObj = (polycard.pictures ?? {}) as Record<string, unknown>;
            const picList = Array.isArray(picturesObj.pictures)
              ? (picturesObj.pictures as Array<Record<string, unknown>>)
              : [];
            const picId = typeof picList[0]?.id === 'string' ? picList[0].id.trim() : '';
            const imageUrl = picId ? `https://http2.mlstatic.com/D_NQ_NP_${picId}-O.jpg` : null;

            const ratingVal =
              typeof signal.reviews_rating === 'number' && Number.isFinite(signal.reviews_rating)
                ? signal.reviews_rating
                : undefined;
            const salesVal =
              typeof signal.sales === 'number' && Number.isFinite(signal.sales)
                ? signal.sales
                : undefined;

            return {
              platform: 'mercadolivre',
              externalId: parsedUrl.externalId,
              title,
              imageUrl,
              canonicalUrl: parsedUrl.canonicalUrl,
              price,
              originalPrice,
              platformDiscount,
              rating: ratingVal,
              sales: salesVal,
              shopName: 'Mercado Livre',
              ...(price <= 0 ? { extra: { partial: true } } : {}),
            };
          }
        }
      }
    } catch {
      // fallback to regex scan below
    }
  }

  const featuredIdx = html.indexOf('card-featured');
  const slice = featuredIdx >= 0 ? html.slice(featuredIdx, featuredIdx + 12_000) : html;
  const linkMatch = slice.match(
    /https?:\/\/(?:www\.mercadolivre\.com\.br\/[^"'\\\s<>]+?(?:\/p\/MLB\d+|\/up\/MLBU\d+)[^"'\\\s<>]*|produto\.mercadolivre\.com\.br\/MLB-\d+[^"'\\\s<>]*)/i,
  );
  if (linkMatch?.[0]) {
    const cleanCandidate = linkMatch[0].replace(/&amp;/gi, '&').replace(/\\u002F/gi, '/');
    const parsedUrl = mercadoLivreAdapter.parseUrl(cleanCandidate);
    if (parsedUrl && !parsedUrl.extra?.isSocialProfile) {
      return {
        platform: 'mercadolivre',
        externalId: parsedUrl.externalId,
        title: titleFromMlSlug(parsedUrl.canonicalUrl),
        canonicalUrl: parsedUrl.canonicalUrl,
        price: 0,
        shopName: 'Mercado Livre',
        extra: { partial: true },
      };
    }
  }

  return null;
}

/** Cache curto: a API é barata e a watchlist precisa de preço fresco. */
const ML_API_CACHE_TTL_SECONDS = 20 * 60;

type MlApiTarget =
  | { kind: 'item'; id: string }
  | { kind: 'catalog'; id: string };

/** Decide qual recurso da API consultar para uma URL já normalizada por parseUrl. */
export function pickMlApiTarget(parsed: ParsedPlatformUrl): MlApiTarget | null {
  let filterItemId: string | undefined = parsed.extra?.itemId;
  let path = '';
  try {
    const u = new URL(parsed.canonicalUrl);
    path = u.pathname;
    filterItemId ??= u.searchParams.get('pdp_filters')?.match(/item_id:(MLB\d+)/i)?.[1]?.toUpperCase();
  } catch {
    // ignore
  }

  if (filterItemId) return { kind: 'item', id: filterItemId };
  const catalogMatch = path.match(/\/p\/(MLB\d+)/i);
  if (catalogMatch?.[1]) return { kind: 'catalog', id: catalogMatch[1].toUpperCase() };
  if (/^MLB\d+$/i.test(parsed.externalId)) return { kind: 'item', id: parsed.externalId.toUpperCase() };
  // MLBU (user product) sem item_id: a API não resolve de forma direta → plano B.
  return null;
}

async function resolveViaOfficialApi(
  ctx: PlatformAccountContext,
  parsed: ParsedPlatformUrl,
  cache: CacheStore,
): Promise<ProductInfo | null> {
  const target = pickMlApiTarget(parsed);
  if (!target) return null;

  const cacheKey = `ahub:ml:api:${parsed.externalId}`;
  const cached = await cache.get(cacheKey);
  if (cached) {
    try {
      return JSON.parse(cached) as ProductInfo;
    } catch {
      // ignore invalid cache
    }
  }

  const accessToken = await ctx.getAccessToken?.();
  if (!accessToken) return null;
  const opts = { accessToken, fetchImpl: ctx.fetchImpl, skipRateLimit: ctx.skipRateLimit };

  try {
    let product: ProductInfo | null = null;
    if (target.kind === 'catalog') {
      const catalog = await getCatalogProduct(target.id, opts);
      product = mapMlCatalogToProduct(catalog, parsed.canonicalUrl);
    } else {
      const [item] = await getItems([target.id], opts);
      if (item) {
        const salePrice = await getItemSalePrice(item.id, opts);
        product = mapMlItemToProduct(item, parsed.canonicalUrl, salePrice);
      }
    }

    if (!product || product.price <= 0) {
      logger.info(
        { externalId: parsed.externalId, target },
        '[ML API] Produto sem preço na API — tentando plano B',
      );
      return null;
    }

    const result: ProductInfo = { ...product, externalId: parsed.externalId };
    await cache.set(cacheKey, JSON.stringify(result), ML_API_CACHE_TTL_SECONDS);
    return result;
  } catch (err) {
    logger.warn(
      { err, externalId: parsed.externalId, target },
      '[ML API] Falha na API oficial — tentando plano B',
    );
    return null;
  }
}

// ---------------------------------------------------------------------------
// Busca (somente API oficial)
// ---------------------------------------------------------------------------

/** Teto de produtos por execução de regra, para não inundar a fila de ofertas. */
const ML_SEARCH_MAX_RESULTS = 40;
/** Quantos produtos de catálogo detalhar por palavra-chave no modo alternativo. */
const ML_CATALOG_DETAIL_LIMIT = 15;
const ML_SITE_SEARCH_BLOCKED_KEY = 'ahub:ml:api:site-search-blocked';
const ML_SITE_SEARCH_BLOCKED_TTL = 6 * 60 * 60;

type MlApiOpts = { accessToken: string; fetchImpl?: FetchLike; skipRateLimit?: boolean };

export function passesRuleFilters(info: ProductInfo, rule: SearchRuleInput): boolean {
  if (info.price <= 0) return false;
  if (rule.minDiscount != null && (info.platformDiscount ?? 0) < rule.minDiscount) return false;
  if (rule.minPrice != null && info.price < rule.minPrice) return false;
  if (rule.maxPrice != null && info.price > rule.maxPrice) return false;
  if (rule.minSales != null && info.sales != null && info.sales < rule.minSales) return false;
  // minRating é ignorado: a API de busca do ML não devolve avaliação.
  return true;
}

function normalizeMlLink(rawUrl: string | undefined, fallbackId: string): ParsedPlatformUrl | null {
  const candidates = [
    rawUrl,
    `https://produto.mercadolivre.com.br/${fallbackId.replace(/^MLB-?/i, 'MLB-')}`,
  ];
  for (const c of candidates) {
    if (!c) continue;
    const parsed = mercadoLivreAdapter.parseUrl(c);
    if (parsed && !parsed.extra?.isSocialProfile) return parsed;
  }
  return null;
}

async function searchMlKeyword(
  keyword: string,
  opts: MlApiOpts,
  cache: CacheStore,
): Promise<ProductInfo[]> {
  // Estratégia 1: busca de anúncios (já traz preço e preço original).
  if (!(await cache.get(ML_SITE_SEARCH_BLOCKED_KEY))) {
    try {
      const results = await searchSiteItems(keyword, opts);
      const out: ProductInfo[] = [];
      for (const r of results) {
        const parsed = normalizeMlLink(r.permalink, r.id);
        if (!parsed) continue;
        out.push(mapMlSearchResultToProduct(r, parsed.canonicalUrl, parsed.externalId));
      }
      return out;
    } catch (err) {
      if (err instanceof MlApiError && (err.status === 401 || err.status === 403)) {
        logger.warn(
          { status: err.status },
          '[ML API] Busca de anúncios recusada para este app — usando busca de catálogo',
        );
        await cache.set(ML_SITE_SEARCH_BLOCKED_KEY, '1', ML_SITE_SEARCH_BLOCKED_TTL);
      } else {
        throw err;
      }
    }
  }

  // Estratégia 2: catálogo + preço do vendedor em destaque (buy box).
  const catalog = await searchCatalogProducts(keyword, opts, 30);
  const out: ProductInfo[] = [];
  for (const entry of catalog.slice(0, ML_CATALOG_DETAIL_LIMIT)) {
    try {
      const canonicalUrl = `https://www.mercadolivre.com.br/p/${entry.id}`;
      const product = mapMlCatalogToProduct(await getCatalogProduct(entry.id, opts), canonicalUrl);
      if (product.price > 0) out.push(product);
    } catch (err) {
      logger.debug({ err, productId: entry.id }, '[ML API] Falha ao detalhar produto de catálogo');
    }
  }
  return out;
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

      if (/^\/social\/[^/]+/i.test(u.pathname)) {
        const refHash = createHash('sha1').update(rawUrl).digest('hex').slice(0, 16);
        return {
          externalId: `ML_SOCIAL_${refHash}`,
          canonicalUrl: rawUrl,
          extra: { isSocialProfile: 'true' },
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
    const isSocialProfile = parsed.extra?.isSocialProfile === 'true';

    // 1º: API oficial (quando conectada). Raspagem fica só como plano B.
    if (!isSocialProfile && ctx.getAccessToken) {
      const viaApi = await resolveViaOfficialApi(ctx, parsed, cache);
      if (viaApi) return viaApi;
    }
    if (ctx.apiOnly) return null;

    const cacheKey = isSocialProfile
      ? `ahub:ml:social:${parsed.externalId}`
      : `ahub:ml:prod:${parsed.externalId}`;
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

    if (isSocialProfile) {
      let socialRes: Response;
      try {
        socialRes = ctx.skipRateLimit
          ? await doFetchUrl(parsed.canonicalUrl)
          : await getLimiter('mercadolivre').schedule(() => doFetchUrl(parsed.canonicalUrl));

        if (socialRes.status >= 300 && socialRes.status < 400) {
          const location = socialRes.headers.get('location');
          await socialRes.body?.cancel().catch(() => {});
          if (!location) return null;
          const nextUrl = new URL(location, parsed.canonicalUrl).toString();
          if (isInterstitialRedirectUrl(nextUrl)) {
            logger.warn(
              { externalId: parsed.externalId, location: nextUrl },
              '[ML] Perfil /social/ redirecionado para login/verificação',
            );
            return null;
          }
          socialRes = ctx.skipRateLimit
            ? await doFetchUrl(nextUrl)
            : await getLimiter('mercadolivre').schedule(() => doFetchUrl(nextUrl));
        }
      } catch (err) {
        logger.warn({ err, url: parsed.canonicalUrl }, '[ML] Erro ao buscar página /social/');
        return null;
      }

      const socialHtml = await socialRes.text();
      if (isAntiBotChallenge(socialRes.status, socialHtml) || !socialRes.ok) {
        logger.warn(
          { status: socialRes.status, externalId: parsed.externalId },
          '[ML] Página /social/ bloqueada ou indisponível',
        );
        return null;
      }

      const socialProduct = parseMlSocialHtml(socialHtml);
      if (!socialProduct) {
        logger.warn(
          { url: parsed.canonicalUrl },
          '[ML] Não foi possível extrair o produto em destaque da página /social/',
        );
        return null;
      }

      if (socialProduct.price > 0) {
        await cache.set(cacheKey, JSON.stringify(socialProduct), ML_CACHE_TTL_SECONDS);
      }
      return socialProduct;
    }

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

  async search(ctx: PlatformAccountContext, rule: SearchRuleInput): Promise<ProductInfo[]> {
    const accessToken = await ctx.getAccessToken?.();
    if (!accessToken) {
      // Busca NUNCA usa o site: sem API conectada, a regra simplesmente não roda.
      throw new Error(
        'Busca no Mercado Livre requer a API oficial conectada (Plataformas → Mercado Livre — API oficial).',
      );
    }

    const keywords = rule.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 5);
    if (keywords.length === 0) {
      throw new Error('Informe ao menos uma palavra-chave para buscar no Mercado Livre.');
    }

    const cache = ctx.cache ?? getDefaultCache();
    const opts = { accessToken, fetchImpl: ctx.fetchImpl, skipRateLimit: ctx.skipRateLimit };
    const found = new Map<string, ProductInfo>();

    for (const kw of keywords) {
      for (const info of await searchMlKeyword(kw, opts, cache)) {
        if (!passesRuleFilters(info, rule)) continue;
        if (!found.has(info.externalId)) found.set(info.externalId, info);
      }
      if (found.size >= ML_SEARCH_MAX_RESULTS) break;
    }

    return Array.from(found.values()).slice(0, ML_SEARCH_MAX_RESULTS);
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
    if (/^\/social\//i.test(clean.pathname)) {
      throw new Error(
        'Link /social/ sem produto identificado — não é possível gerar link de afiliado direto.',
      );
    }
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

    const linkPart = `Links de afiliado OK (matt_word=${mattWord}, matt_tool=${mattTool})`;
    const accessToken = await ctx.getAccessToken?.();
    if (!accessToken) {
      return {
        ok: true,
        message: `${linkPart}. API oficial não conectada — dados de produto via modo sem API.`,
      };
    }
    try {
      const me = await getMe({ accessToken, fetchImpl: ctx.fetchImpl, skipRateLimit: true });
      return { ok: true, message: `${linkPart}. API oficial conectada como ${me.nickname}.` };
    } catch (err) {
      return {
        ok: false,
        message: `${linkPart}, mas a API oficial falhou: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },
};
