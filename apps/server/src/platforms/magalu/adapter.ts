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
} from '../types.js';

const MAGALU_CACHE_TTL_SECONDS = 6 * 60 * 60;

export function normalizeMagaluStoreSlug(rawSlug: string): string {
  const clean = rawSlug.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!clean) return '';
  return clean.startsWith('magazine') ? clean : `magazine${clean}`;
}

interface LdProduct {
  '@type'?: string;
  name?: string;
  image?: string | string[];
  offers?: { price?: string | number } | Array<{ price?: string | number }>;
}

export function parseMagaluProductHtml(
  html: string,
  externalId: string,
  canonicalUrl: string,
): ProductInfo | null {
  const $ = cheerio.load(html);

  let ldFound: LdProduct | undefined;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (ldFound !== undefined) return;
    try {
      const raw = JSON.parse($(el).text()) as unknown;
      const list = Array.isArray(raw) ? raw : [raw];
      for (const item of list) {
        if (item && typeof item === 'object' && (item as LdProduct)['@type'] === 'Product') {
          ldFound = item as LdProduct;
          break;
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  });

  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim();
  const ogImage = $('meta[property="og:image"]').attr('content')?.trim() ?? null;

  const title = ldFound?.name?.trim() || ogTitle || '';
  if (!title) return null;

  const offer = Array.isArray(ldFound?.offers) ? ldFound.offers[0] : ldFound?.offers;
  let price = offer?.price != null ? parseFloat(String(offer.price)) : 0;
  if (!Number.isFinite(price) || price <= 0) {
    const metaPrice = $('meta[property="product:price:amount"]').attr('content');
    if (metaPrice) {
      const p = parseFloat(metaPrice);
      if (Number.isFinite(p) && p > 0) price = p;
    }
  }
  if (!Number.isFinite(price)) price = 0;

  const ldImage = Array.isArray(ldFound?.image) ? ldFound.image[0] : ldFound?.image;

  return {
    platform: 'magalu',
    externalId,
    title,
    imageUrl: ldImage ?? ogImage,
    canonicalUrl,
    price,
    originalPrice: null,
    platformDiscount: null,
    shopName: 'Magalu',
  };
}

export const magaluAdapter: PlatformAdapter = {
  id: 'magalu',

  matchUrl(rawUrl: string): boolean {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return (
        host === 'magazineluiza.com.br' ||
        host.endsWith('.magazineluiza.com.br') ||
        host === 'magazinevoce.com.br' ||
        host.endsWith('.magazinevoce.com.br') ||
        host === 'divulgador.magalu.com'
      );
    } catch {
      return false;
    }
  },

  parseUrl(rawUrl: string): ParsedPlatformUrl | null {
    try {
      const u = new URL(rawUrl);
      const host = u.hostname.toLowerCase();
      if (!host.includes('magazineluiza.com.br') && !host.includes('magazinevoce.com.br')) {
        return null;
      }

      const cleanPath = u.pathname.replace(/^\/magazine[^/]+/i, '');
      const match = cleanPath.match(/\/p\/([a-z0-9]+)/i);
      if (!match?.[1]) return null;

      return {
        externalId: match[1].toLowerCase(),
        canonicalUrl: `https://www.magazineluiza.com.br${cleanPath}`,
      };
    } catch {
      return null;
    }
  },

  async resolveProduct(ctx: PlatformAccountContext, rawUrl: string): Promise<ProductInfo | null> {
    const parsed = this.parseUrl(rawUrl);
    if (!parsed) return null;

    const cache = ctx.cache ?? getDefaultCache();
    const cacheKey = `ahub:magalu:prod:${parsed.externalId}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as ProductInfo;
      } catch {
        // ignore invalid cache
      }
    }

    const doFetch = () =>
      fetchWithTimeout(parsed.canonicalUrl, {
        fetchImpl: ctx.fetchImpl,
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'pt-BR,pt;q=0.9',
        },
      });

    let res: Response;
    try {
      res = ctx.skipRateLimit
        ? await doFetch()
        : await getLimiter('magalu').schedule(doFetch);
    } catch (err) {
      logger.warn({ err, id: parsed.externalId }, '[Magalu] Erro ao buscar página');
      return {
        platform: 'magalu',
        externalId: parsed.externalId,
        title: `Produto Magalu ${parsed.externalId}`,
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Magalu',
        extra: { partial: true },
      };
    }

    if (!res.ok) {
      return {
        platform: 'magalu',
        externalId: parsed.externalId,
        title: `Produto Magalu ${parsed.externalId}`,
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Magalu',
        extra: { partial: true, status: res.status },
      };
    }

    const html = await res.text();
    const info = parseMagaluProductHtml(html, parsed.externalId, parsed.canonicalUrl);
    if (!info) {
      return {
        platform: 'magalu',
        externalId: parsed.externalId,
        title: `Produto Magalu ${parsed.externalId}`,
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Magalu',
        extra: { partial: true },
      };
    }

    if (info.price > 0) {
      await cache.set(cacheKey, JSON.stringify(info), MAGALU_CACHE_TTL_SECONDS);
    }
    return info;
  },

  async buildAffiliateLink(
    ctx: PlatformAccountContext,
    canonicalUrl: string,
  ): Promise<string> {
    const rawSlug = String(ctx.config.storeSlug ?? ctx.credentials.storeSlug ?? '');
    const normalizedSlug = normalizeMagaluStoreSlug(rawSlug);
    if (!normalizedSlug) {
      throw new Error('Nome da loja Parceiro Magalu (storeSlug) não configurado neste workspace');
    }

    const parsed = this.parseUrl(canonicalUrl);
    const targetUrl = new URL(parsed?.canonicalUrl ?? canonicalUrl);
    const cleanPath = targetUrl.pathname.replace(/^\/magazine[^/]+/i, '');
    return `https://www.magazinevoce.com.br/${normalizedSlug}${cleanPath}`;
  },

  async healthCheck(ctx: PlatformAccountContext): Promise<{ ok: boolean; message: string }> {
    const slug = normalizeMagaluStoreSlug(
      String(ctx.config.storeSlug ?? ctx.credentials.storeSlug ?? ''),
    );
    if (!slug) {
      return { ok: false, message: 'storeSlug do Parceiro Magalu não configurado' };
    }
    return { ok: true, message: `Parceiro Magalu configurado (${slug})` };
  },
};
