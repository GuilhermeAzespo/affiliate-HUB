import * as cheerio from 'cheerio';
import { getDefaultCache } from '../../lib/cache.js';
import { fetchWithTimeout } from '../../lib/http.js';
import { getLimiter } from '../../lib/limiters.js';
import { logger } from '../../lib/logger.js';
import type {
  ParsedPlatformUrl,
  PlatformAccountContext,
  PlatformAdapter,
  ProductInfo,
  SearchRuleInput,
} from '../types.js';

export const KABUM_CATALOG_API = 'https://servicespub.prod.api.aws.grupokabum.com.br/catalog/v2';
export const KABUM_AWIN_MID = '17729';

interface KabumRawAttributes {
  title?: string;
  name?: string;
  price?: string | number;
  price_with_discount?: string | number;
  old_price?: string | number;
  discount_percentage?: string | number;
  product_link?: string;
  available?: boolean;
  photos?: { g?: string[]; gg?: string[]; m?: string[] };
  images?: string[];
  menu?: string;
  rating?: number | string;
  score_of_ratings?: number | string;
  number_of_ratings?: number | string;
}

interface KabumRawItem {
  id?: string | number;
  attributes?: KabumRawAttributes;
}

function getAwinCreds(ctx: PlatformAccountContext): {
  publisherId: string;
  apiToken?: string;
} {
  const publisherId = String(
    ctx.config.awinPublisherId ?? ctx.config.awinAffid ?? ctx.credentials.awinPublisherId ?? '',
  ).trim();
  const apiToken = String(ctx.credentials.awinApiToken ?? ctx.credentials.awinApiKey ?? '').trim();
  return {
    publisherId,
    apiToken: apiToken || undefined,
  };
}

export function sanitizeClickref(subId?: string): string {
  if (!subId) return '';
  return subId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 50);
}

export function buildAwinFallbackLink(
  publisherId: string,
  destinationUrl: string,
  subId?: string,
): string {
  const clickref = sanitizeClickref(subId);
  const params = new URLSearchParams({
    awinmid: KABUM_AWIN_MID,
    awinaffid: publisherId,
  });
  if (clickref) {
    params.set('clickref', clickref);
  }
  params.set('ued', destinationUrl);
  return `https://www.awin1.com/cread.php?${params.toString()}`;
}

export function mapKabumItem(item: KabumRawItem): ProductInfo | null {
  const attr = (item.attributes ?? item) as KabumRawAttributes;
  const externalId = String(item.id ?? '').trim();
  const title = String(attr.title ?? attr.name ?? '').trim();

  if (!externalId || !title || attr.available === false) {
    return null;
  }

  const basePrice = parseFloat(String(attr.price ?? '0'));
  const pixPrice = parseFloat(String(attr.price_with_discount ?? '0'));
  const hasPixDiscount = Number.isFinite(pixPrice) && pixPrice > 0 && (basePrice <= 0 || pixPrice < basePrice);

  const price = hasPixDiscount ? pixPrice : basePrice;
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }

  const oldPriceRaw = parseFloat(String(attr.old_price ?? '0'));
  let originalPrice: number | null = null;
  if (Number.isFinite(oldPriceRaw) && oldPriceRaw > price) {
    originalPrice = oldPriceRaw;
  } else if (hasPixDiscount && Number.isFinite(basePrice) && basePrice > price) {
    originalPrice = basePrice;
  }

  const discountRaw = parseInt(String(attr.discount_percentage ?? '0'), 10);
  const platformDiscount =
    Number.isFinite(discountRaw) && discountRaw > 0
      ? discountRaw
      : originalPrice && originalPrice > price
        ? Math.round((1 - price / originalPrice) * 100)
        : null;

  const slug = String(attr.product_link ?? '').replace(/^\/+/, '');
  const canonicalUrl = slug
    ? `https://www.kabum.com.br/produto/${externalId}/${slug}`
    : `https://www.kabum.com.br/produto/${externalId}`;

  const imageUrl =
    attr.photos?.g?.[0] ?? attr.photos?.gg?.[0] ?? attr.photos?.m?.[0] ?? attr.images?.[0] ?? null;

  const rawRating = attr.score_of_ratings ?? attr.rating;
  const ratingParsed = rawRating != null ? parseFloat(String(rawRating)) : null;
  const rating = ratingParsed != null && Number.isFinite(ratingParsed) && ratingParsed > 0 ? ratingParsed : null;

  return {
    platform: 'kabum',
    externalId,
    title,
    imageUrl,
    canonicalUrl,
    price,
    originalPrice,
    platformDiscount,
    rating,
    sales: null,
    commissionRate: null,
    shopName: 'KaBuM!',
    category: attr.menu ? String(attr.menu) : null,
    extra: hasPixDiscount ? { pix: true } : undefined,
  };
}

function runKabumCall<T>(ctx: PlatformAccountContext, fn: () => Promise<T>): Promise<T> {
  if (ctx.skipRateLimit) return fn();
  return getLimiter('kabum').schedule(fn);
}

function runAwinCall<T>(ctx: PlatformAccountContext, fn: () => Promise<T>): Promise<T> {
  if (ctx.skipRateLimit) return fn();
  return getLimiter('awin').schedule(fn);
}

interface LdJsonProduct {
  '@type'?: string;
  name?: string;
  image?: string | string[];
  offers?: { price?: string | number } | Array<{ price?: string | number }>;
}

function parseJsonLdFromHtml(html: string, externalId: string, canonicalUrl: string): ProductInfo | null {
  const $ = cheerio.load(html);

  let ldProduct: LdJsonProduct | undefined;

  $('script[type="application/ld+json"]').each((_, el) => {
    if (ldProduct !== undefined) return;
    try {
      const raw = JSON.parse($(el).text()) as unknown;
      const items = Array.isArray(raw) ? raw : [raw];
      for (const entry of items) {
        if (entry && typeof entry === 'object' && (entry as LdJsonProduct)['@type'] === 'Product') {
          ldProduct = entry as LdJsonProduct;
          break;
        }
      }
    } catch {
      // ignore invalid ld+json
    }
  });

  const found = ldProduct as LdJsonProduct | undefined;
  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim();
  const ogImage = $('meta[property="og:image"]').attr('content')?.trim() ?? null;
  const title = found?.name?.trim() || ogTitle;

  const offer = Array.isArray(found?.offers) ? found?.offers[0] : found?.offers;
  const price = offer?.price != null ? parseFloat(String(offer.price)) : 0;

  if (!title || !Number.isFinite(price) || price <= 0) return null;

  const imageFromLd = Array.isArray(found?.image) ? found?.image[0] : found?.image;

  return {
    platform: 'kabum',
    externalId,
    title,
    imageUrl: imageFromLd ?? ogImage,
    canonicalUrl,
    price,
    originalPrice: null,
    platformDiscount: null,
    shopName: 'KaBuM!',
  };
}

export const kabumAdapter: PlatformAdapter = {
  id: 'kabum',

  matchUrl(rawUrl: string): boolean {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return host === 'kabum.com.br' || host.endsWith('.kabum.com.br');
    } catch {
      return false;
    }
  },

  parseUrl(rawUrl: string): ParsedPlatformUrl | null {
    try {
      const u = new URL(rawUrl);
      if (!u.hostname.toLowerCase().includes('kabum.com.br')) return null;

      const match = u.pathname.match(/\/produto\/(\d+)(?:\/([^/?#]+))?/);
      if (!match?.[1]) return null;

      const externalId = match[1];
      const slug = match[2];
      const canonicalUrl = slug
        ? `https://www.kabum.com.br/produto/${externalId}/${slug}`
        : `https://www.kabum.com.br/produto/${externalId}`;

      return {
        externalId,
        canonicalUrl,
      };
    } catch {
      return null;
    }
  },

  async search(ctx: PlatformAccountContext, rule: SearchRuleInput): Promise<ProductInfo[]> {
    const keywords = rule.keywords.length > 0 ? rule.keywords.slice(0, 5) : ['ofertas'];

    const results = await Promise.all(
      keywords.map(async (kw) => {
        const url = `${KABUM_CATALOG_API}/products?query=${encodeURIComponent(kw.trim())}&page_number=1&page_size=30`;
        const res = await runKabumCall(ctx, () =>
          fetchWithTimeout(url, {
            fetchImpl: ctx.fetchImpl,
            headers: {
              Accept: 'application/json',
              Referer: 'https://www.kabum.com.br/',
              Origin: 'https://www.kabum.com.br',
            },
          }),
        );

        if (!res.ok) {
          const text = await res.text();
          if (res.status === 404 && text.includes('CATALOG_NOT_MATCH')) {
            return [];
          }
          throw new Error(`KaBuM! catálogo HTTP ${res.status}: ${text.slice(0, 200)}`);
        }

        const json = (await res.json()) as { data?: KabumRawItem[] };
        return json.data ?? [];
      }),
    );

    const uniqueMap = new Map<string, ProductInfo>();
    for (const raw of results.flat()) {
      const mapped = mapKabumItem(raw);
      if (!mapped) continue;

      if (rule.minDiscount != null && (mapped.platformDiscount ?? 0) < rule.minDiscount) continue;
      if (rule.minPrice != null && mapped.price < rule.minPrice) continue;
      if (rule.maxPrice != null && mapped.price > rule.maxPrice) continue;
      if (rule.minRating != null && (mapped.rating ?? 0) < rule.minRating) continue;

      if (!uniqueMap.has(mapped.externalId)) {
        uniqueMap.set(mapped.externalId, mapped);
      }
    }

    return Array.from(uniqueMap.values());
  },

  async resolveProduct(ctx: PlatformAccountContext, rawUrl: string): Promise<ProductInfo | null> {
    const parsed = this.parseUrl(rawUrl);
    if (!parsed) return null;

    // Tentativa 1: endpoint direto do catálogo
    try {
      const url = `${KABUM_CATALOG_API}/products/${parsed.externalId}`;
      const res = await runKabumCall(ctx, () =>
        fetchWithTimeout(url, {
          fetchImpl: ctx.fetchImpl,
          headers: {
            Accept: 'application/json',
            Referer: 'https://www.kabum.com.br/',
            Origin: 'https://www.kabum.com.br',
          },
        }),
      );

      if (res.ok) {
        const json = (await res.json()) as { data?: KabumRawItem };
        const item = json.data ?? (json as unknown as KabumRawItem);
        const mapped = mapKabumItem(item);
        if (mapped) return mapped;
      }
    } catch (err) {
      logger.warn({ err, id: parsed.externalId }, '[KaBuM] Fallback para HTML após falha no endpoint direto');
    }

    // Tentativa 2: JSON-LD / OG na página do produto
    const pageRes = await runKabumCall(ctx, () =>
      fetchWithTimeout(parsed.canonicalUrl, {
        fetchImpl: ctx.fetchImpl,
        headers: {
          Accept: 'text/html,application/xhtml+xml',
        },
      }),
    );

    if (!pageRes.ok) return null;
    const html = await pageRes.text();
    return parseJsonLdFromHtml(html, parsed.externalId, parsed.canonicalUrl);
  },

  async buildAffiliateLink(
    ctx: PlatformAccountContext,
    canonicalUrl: string,
    opts: { subId?: string },
  ): Promise<string> {
    const { publisherId, apiToken } = getAwinCreds(ctx);
    if (!publisherId) {
      throw new Error('Publisher ID da AWIN (awinPublisherId) não configurado para KaBuM!');
    }

    const cache = ctx.cache ?? getDefaultCache();
    const clickref = sanitizeClickref(opts.subId);
    const cacheKey = `ahub:aff:kabum:${ctx.workspaceId}:${canonicalUrl}:${clickref}`;

    const cached = await cache.get(cacheKey);
    if (cached) return cached;

    if (apiToken) {
      try {
        const endpoint = `https://api.awin.com/publishers/${encodeURIComponent(publisherId)}/linkbuilder/generate`;
        const res = await runAwinCall(ctx, () =>
          fetchWithTimeout(endpoint, {
            method: 'POST',
            fetchImpl: ctx.fetchImpl,
            headers: {
              Authorization: `Bearer ${apiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              advertiserId: Number(KABUM_AWIN_MID),
              destinationUrl: canonicalUrl,
              ...(clickref ? { parameters: { clickref } } : {}),
              shorten: true,
            }),
          }),
        );

        if (res.ok) {
          const data = (await res.json()) as { shortUrl?: string; url?: string };
          const link = data.shortUrl ?? data.url;
          if (link) {
            await cache.set(cacheKey, link, 24 * 60 * 60);
            return link;
          }
        } else {
          logger.warn({ status: res.status }, '[AWIN] Link Builder falhou, usando fallback cread.php');
        }
      } catch (err) {
        logger.warn({ err }, '[AWIN] Erro no Link Builder API, usando fallback cread.php');
      }
    }

    const fallback = buildAwinFallbackLink(publisherId, canonicalUrl, clickref);
    await cache.set(cacheKey, fallback, 24 * 60 * 60);
    return fallback;
  },

  async healthCheck(ctx: PlatformAccountContext): Promise<{ ok: boolean; message: string }> {
    const { publisherId } = getAwinCreds(ctx);
    if (!publisherId) {
      return { ok: false, message: 'awinPublisherId não configurado' };
    }
    try {
      const items = await this.search!(ctx, { keywords: ['ssd'] });
      return {
        ok: true,
        message: `KaBuM! OK (${items.length} itens no catálogo de teste, AWIN ${publisherId})`,
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
