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

const AMAZON_CACHE_TTL_SECONDS = 6 * 60 * 60;

function parseBrMoney(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;
  let norm = cleaned;
  if (norm.includes(',')) {
    norm = norm.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(norm)) {
    norm = norm.replace(/\./g, '');
  }
  const n = parseFloat(norm);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function isAmazonBlocked(status: number, html: string): boolean {
  if (status === 403 || status === 503 || status === 429) return true;
  const lower = html.toLowerCase();
  return (
    lower.includes('validatecaptcha') ||
    lower.includes('opfcaptcha') ||
    lower.includes('enter the characters you see below') ||
    lower.includes('digite os caracteres que você vê')
  );
}

export function parseAmazonProductHtml(
  html: string,
  externalId: string,
  canonicalUrl: string,
): ProductInfo | null {
  const $ = cheerio.load(html);

  const title =
    $('#productTitle').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    '';

  const imageUrl =
    $('#landingImage').attr('data-old-hires')?.trim() ||
    $('#landingImage').attr('src')?.trim() ||
    $('meta[property="og:image"]').attr('content')?.trim() ||
    null;

  let price = 0;
  const priceSelectors = [
    '.priceToPay .a-offscreen',
    '#corePriceDisplay_desktop_feature_div .a-offscreen',
    '#corePrice_feature_div .a-offscreen',
    '#priceblock_ourprice',
  ];
  for (const sel of priceSelectors) {
    const raw = $(sel).first().text().trim();
    if (raw) {
      const parsed = parseBrMoney(raw);
      if (parsed > 0) {
        price = parsed;
        break;
      }
    }
  }

  if (!price) {
    const metaPrice = $('meta[property="product:price:amount"]').attr('content');
    if (metaPrice) {
      const p = parseFloat(metaPrice);
      if (Number.isFinite(p) && p > 0) price = p;
    }
  }

  if (!price) {
    $('script[type="application/ld+json"]').each((_, el) => {
      if (price > 0) return;
      try {
        const raw = JSON.parse($(el).text()) as {
          '@type'?: string;
          offers?: { price?: string | number } | Array<{ price?: string | number }>;
        };
        if (raw['@type'] === 'Product') {
          const offer = Array.isArray(raw.offers) ? raw.offers[0] : raw.offers;
          const p = offer?.price != null ? parseFloat(String(offer.price)) : 0;
          if (Number.isFinite(p) && p > 0) price = p;
        }
      } catch {
        // ignore invalid ld+json
      }
    });
  }

  let originalPrice: number | null = null;
  const origRaw = $('.basisPrice .a-offscreen').first().text().trim();
  if (origRaw) {
    const op = parseBrMoney(origRaw);
    if (op > price) originalPrice = op;
  }

  if (!title) return null;

  const platformDiscount =
    originalPrice && price > 0 && originalPrice > price
      ? Math.round((1 - price / originalPrice) * 100)
      : null;

  return {
    platform: 'amazon',
    externalId,
    title,
    imageUrl,
    canonicalUrl,
    price,
    originalPrice,
    platformDiscount,
    shopName: 'Amazon',
  };
}

export const amazonAdapter: PlatformAdapter = {
  id: 'amazon',

  matchUrl(rawUrl: string): boolean {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return (
        host === 'amazon.com.br' ||
        host.endsWith('.amazon.com.br') ||
        host === 'amzn.to' ||
        host === 'a.co'
      );
    } catch {
      return false;
    }
  },

  parseUrl(rawUrl: string): ParsedPlatformUrl | null {
    try {
      const u = new URL(rawUrl);
      if (!u.hostname.toLowerCase().includes('amazon.com.br')) return null;

      const patterns = [
        /\/-\/[a-z]{2}\/dp\/([A-Z0-9]{10})/i,
        /\/dp\/([A-Z0-9]{10})/i,
        /\/gp\/product\/([A-Z0-9]{10})/i,
        /\/gp\/aw\/d\/([A-Z0-9]{10})/i,
      ];

      for (const re of patterns) {
        const m = u.pathname.match(re);
        if (m?.[1]) {
          const asin = m[1].toUpperCase();
          return {
            externalId: asin,
            canonicalUrl: `https://www.amazon.com.br/dp/${asin}`,
          };
        }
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
    const cacheKey = `ahub:amz:prod:${parsed.externalId}`;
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
        : await getLimiter('amazon').schedule(doFetch);
    } catch (err) {
      logger.warn({ err, asin: parsed.externalId }, '[Amazon] Erro ao buscar página');
      return {
        platform: 'amazon',
        externalId: parsed.externalId,
        title: `Produto Amazon ${parsed.externalId}`,
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Amazon',
        extra: { partial: true },
      };
    }

    const html = await res.text();
    if (isAmazonBlocked(res.status, html)) {
      logger.warn({ status: res.status, asin: parsed.externalId }, '[Amazon] Captcha/bloqueio — parando sem retry');
      return {
        platform: 'amazon',
        externalId: parsed.externalId,
        title: `Produto Amazon ${parsed.externalId}`,
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Amazon',
        extra: { partial: true, blocked: true },
      };
    }

    const info = parseAmazonProductHtml(html, parsed.externalId, parsed.canonicalUrl);
    if (!info) {
      return {
        platform: 'amazon',
        externalId: parsed.externalId,
        title: `Produto Amazon ${parsed.externalId}`,
        canonicalUrl: parsed.canonicalUrl,
        price: 0,
        shopName: 'Amazon',
        extra: { partial: true },
      };
    }

    if (info.price > 0) {
      await cache.set(cacheKey, JSON.stringify(info), AMAZON_CACHE_TTL_SECONDS);
    }
    return info;
  },

  async buildAffiliateLink(
    ctx: PlatformAccountContext,
    canonicalUrl: string,
  ): Promise<string> {
    const associateTag = String(
      ctx.config.associateTag ?? ctx.credentials.associateTag ?? '',
    ).trim();
    if (!associateTag) {
      throw new Error('Tag de Associado Amazon (associateTag) não configurada neste workspace');
    }

    const parsed = this.parseUrl(canonicalUrl);
    const base = parsed?.canonicalUrl ?? canonicalUrl.split('?')[0]!;
    const u = new URL(base);
    u.search = '';
    u.hash = '';
    u.searchParams.set('tag', associateTag);
    return u.toString();
  },

  async healthCheck(ctx: PlatformAccountContext): Promise<{ ok: boolean; message: string }> {
    const associateTag = String(
      ctx.config.associateTag ?? ctx.credentials.associateTag ?? '',
    ).trim();
    if (!associateTag) {
      return { ok: false, message: 'associateTag não configurada' };
    }
    return { ok: true, message: `Amazon Associados configurada (tag=${associateTag})` };
  },
};
