import crypto from 'node:crypto';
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

export const ALIEXPRESS_SYNC_URL = 'https://api-sg.aliexpress.com/sync';

export function buildAliExpressSignature(
  params: Record<string, string>,
  appSecret: string,
): string {
  const keys = Object.keys(params)
    .filter((k) => k !== 'sign')
    .sort();
  let baseString = '';
  for (const k of keys) {
    baseString += `${k}${params[k]}`;
  }
  return crypto
    .createHmac('sha256', appSecret)
    .update(baseString, 'utf8')
    .digest('hex')
    .toUpperCase();
}

export function parseAliExpressLinkResponse(json: unknown): string | null {
  const data = json as {
    aliexpress_affiliate_link_generate_response?: {
      resp_result?: {
        result?: {
          promotion_links?: {
            promotion_link?: Array<{ promotion_link?: string }>;
          };
        };
      };
    };
  };

  const link =
    data?.aliexpress_affiliate_link_generate_response?.resp_result?.result?.promotion_links
      ?.promotion_link?.[0]?.promotion_link;

  return typeof link === 'string' && link.length > 0 ? link : null;
}

function getAliExpressCreds(ctx: PlatformAccountContext): {
  appKey: string;
  appSecret: string;
  trackingId: string;
} {
  const appKey = String(ctx.credentials.appKey ?? ctx.config.appKey ?? '').trim();
  const appSecret = String(ctx.credentials.appSecret ?? '').trim();
  const trackingId = String(ctx.config.trackingId ?? 'default').trim() || 'default';
  return { appKey, appSecret, trackingId };
}

async function callAliExpressSync(
  ctx: PlatformAccountContext,
  params: Record<string, string>,
  appSecret: string,
): Promise<unknown> {
  const signedParams: Record<string, string> = {
    ...params,
    sign: buildAliExpressSignature(params, appSecret),
  };

  const exec = () =>
    fetchWithTimeout(ALIEXPRESS_SYNC_URL, {
      method: 'POST',
      fetchImpl: ctx.fetchImpl,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
      body: new URLSearchParams(signedParams).toString(),
    });

  const res = ctx.skipRateLimit
    ? await exec()
    : await getLimiter('aliexpress').schedule(exec);

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`AliExpress HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  return res.json();
}

export const aliExpressAdapter: PlatformAdapter = {
  id: 'aliexpress',

  matchUrl(rawUrl: string): boolean {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return (
        host === 'aliexpress.com' ||
        host.endsWith('.aliexpress.com') ||
        host === 's.click.aliexpress.com'
      );
    } catch {
      return false;
    }
  },

  parseUrl(rawUrl: string): ParsedPlatformUrl | null {
    try {
      const u = new URL(rawUrl);
      if (!u.hostname.toLowerCase().includes('aliexpress.com')) return null;

      const match = u.pathname.match(/\/(?:item|i)\/(\d+)\.html/i);
      if (!match?.[1]) return null;

      const externalId = match[1];
      return {
        externalId,
        canonicalUrl: `https://pt.aliexpress.com/item/${externalId}.html`,
      };
    } catch {
      return null;
    }
  },

  async resolveProduct(ctx: PlatformAccountContext, rawUrl: string): Promise<ProductInfo | null> {
    const parsed = this.parseUrl(rawUrl);
    if (!parsed) return null;

    const { appKey, appSecret, trackingId } = getAliExpressCreds(ctx);

    if (appKey && appSecret) {
      try {
        const json = (await callAliExpressSync(
          ctx,
          {
            method: 'aliexpress.affiliate.productdetail.get',
            app_key: appKey,
            sign_method: 'sha256',
            timestamp: String(Date.now()),
            format: 'json',
            simplify: 'true',
            product_ids: parsed.externalId,
            target_currency: 'BRL',
            target_language: 'PT',
            tracking_id: trackingId,
          },
          appSecret,
        )) as {
          aliexpress_affiliate_productdetail_get_response?: {
            resp_result?: {
              result?: {
                products?: {
                  product?: Array<{
                    product_title?: string;
                    product_main_image_url?: string;
                    target_sale_price?: string;
                    target_original_price?: string;
                    discount?: string;
                  }>;
                };
              };
            };
          };
        };

        const prod =
          json?.aliexpress_affiliate_productdetail_get_response?.resp_result?.result?.products
            ?.product?.[0];
        if (prod?.product_title) {
          const price = parseFloat(String(prod.target_sale_price ?? '0')) || 0;
          const orig = parseFloat(String(prod.target_original_price ?? '0')) || null;
          const disc = parseInt(String(prod.discount ?? '0').replace(/\D/g, ''), 10) || null;
          return {
            platform: 'aliexpress',
            externalId: parsed.externalId,
            title: prod.product_title,
            imageUrl: prod.product_main_image_url ?? null,
            canonicalUrl: parsed.canonicalUrl,
            price,
            originalPrice: orig && orig > price ? orig : null,
            platformDiscount: disc,
            shopName: 'AliExpress',
          };
        }
      } catch (err) {
        logger.warn({ err, id: parsed.externalId }, '[AliExpress] Fallback para OG tags');
      }
    }

    try {
      const res = await fetchWithTimeout(parsed.canonicalUrl, {
        fetchImpl: ctx.fetchImpl,
        headers: { Accept: 'text/html' },
      });
      if (res.ok) {
        const html = await res.text();
        const $ = cheerio.load(html);
        const ogTitle = $('meta[property="og:title"]').attr('content')?.trim();
        const ogImage = $('meta[property="og:image"]').attr('content')?.trim() ?? null;
        if (ogTitle) {
          return {
            platform: 'aliexpress',
            externalId: parsed.externalId,
            title: ogTitle,
            imageUrl: ogImage,
            canonicalUrl: parsed.canonicalUrl,
            price: 0,
            shopName: 'AliExpress',
            extra: { partial: true },
          };
        }
      }
    } catch {
      // ignore network error
    }

    return {
      platform: 'aliexpress',
      externalId: parsed.externalId,
      title: `Produto AliExpress ${parsed.externalId}`,
      canonicalUrl: parsed.canonicalUrl,
      price: 0,
      shopName: 'AliExpress',
      extra: { partial: true },
    };
  },

  async buildAffiliateLink(
    ctx: PlatformAccountContext,
    canonicalUrl: string,
  ): Promise<string> {
    const { appKey, appSecret, trackingId } = getAliExpressCreds(ctx);
    if (!appKey || !appSecret) {
      throw new Error('Credenciais AliExpress Portals (appKey e appSecret) não configuradas');
    }

    const cache = ctx.cache ?? getDefaultCache();
    const cacheKey = `ahub:aff:ali:${ctx.workspaceId}:${canonicalUrl}:${trackingId}`;
    const cached = await cache.get(cacheKey);
    if (cached) return cached;

    const json = await callAliExpressSync(
      ctx,
      {
        method: 'aliexpress.affiliate.link.generate',
        app_key: appKey,
        sign_method: 'sha256',
        timestamp: String(Date.now()),
        promotion_link_type: '0',
        source_values: canonicalUrl,
        tracking_id: trackingId,
        format: 'json',
        simplify: 'true',
      },
      appSecret,
    );

    const promoLink = parseAliExpressLinkResponse(json);
    if (!promoLink) {
      throw new Error('AliExpress Portals API não retornou promotion_link');
    }

    await cache.set(cacheKey, promoLink, 24 * 60 * 60);
    return promoLink;
  },

  async healthCheck(ctx: PlatformAccountContext): Promise<{ ok: boolean; message: string }> {
    const { appKey, appSecret, trackingId } = getAliExpressCreds(ctx);
    if (!appKey || !appSecret || !trackingId) {
      return { ok: false, message: 'appKey, appSecret e trackingId são obrigatórios' };
    }
    return {
      ok: true,
      message: `AliExpress Portals configurado (trackingId=${trackingId})`,
    };
  },
};
