import { getDefaultCache } from '../../lib/cache.js';
import { getLimiter } from '../../lib/limiters.js';
import type {
  ParsedPlatformUrl,
  PlatformAccountContext,
  PlatformAdapter,
  ProductInfo,
  SearchRuleInput,
} from '../types.js';
import { shopeeGraphql } from './client.js';

export interface ShopeeProductNode {
  itemId: string | number;
  shopId?: string | number;
  productName: string;
  productLink?: string;
  offerLink?: string;
  imageUrl?: string;
  priceMin?: string | number;
  priceMax?: string | number;
  priceDiscountRate?: number | string | null;
  sales?: number | string | null;
  ratingStar?: number | string | null;
  commissionRate?: number | string | null;
  shopName?: string | null;
}

const PRODUCT_OFFER_FIELDS = `
  itemId
  shopId
  productName
  productLink
  offerLink
  imageUrl
  priceMin
  priceMax
  priceDiscountRate
  sales
  ratingStar
  commissionRate
  shopName
`;

function getShopeeCreds(ctx: PlatformAccountContext): { appId: string; secret: string } {
  const appId = String(ctx.credentials.appId ?? ctx.config.appId ?? '').trim();
  const secret = String(ctx.credentials.secret ?? '').trim();
  if (!appId || !secret) {
    throw new Error('Credenciais da Shopee (appId e secret) não configuradas neste workspace');
  }
  return { appId, secret };
}

export function sanitizeShopeeSubId(subId?: string): string {
  if (!subId) return '';
  return subId.replace(/[^A-Za-z0-9]/g, '').slice(0, 50);
}

export function mapShopeeNode(node: ShopeeProductNode): ProductInfo | null {
  const externalId = String(node.itemId ?? '').trim();
  const title = String(node.productName ?? '').trim();
  const price = parseFloat(String(node.priceMin ?? 0));

  if (!externalId || !title || !Number.isFinite(price) || price <= 0) {
    return null;
  }

  const rawDiscount = node.priceDiscountRate != null ? Number(node.priceDiscountRate) : null;
  const platformDiscount =
    rawDiscount != null && Number.isFinite(rawDiscount) && rawDiscount > 0
      ? Math.round(rawDiscount)
      : null;

  const originalPrice =
    platformDiscount != null && platformDiscount > 0 && platformDiscount < 100
      ? Number((price / (1 - platformDiscount / 100)).toFixed(2))
      : null;

  const rawCommission = node.commissionRate != null ? parseFloat(String(node.commissionRate)) : null;
  const commissionRate =
    rawCommission != null && Number.isFinite(rawCommission) ? rawCommission : null;

  const rawRating = node.ratingStar != null ? parseFloat(String(node.ratingStar)) : null;
  const rating = rawRating != null && Number.isFinite(rawRating) && rawRating > 0 ? rawRating : null;

  const rawSales = node.sales != null ? parseInt(String(node.sales), 10) : null;
  const sales = rawSales != null && Number.isFinite(rawSales) ? rawSales : null;

  const shopId = node.shopId != null ? String(node.shopId).trim() : '';
  const canonicalUrl = shopId
    ? `https://shopee.com.br/product/${shopId}/${externalId}`
    : (node.productLink ?? `https://shopee.com.br/search?keyword=${encodeURIComponent(title)}`);

  return {
    platform: 'shopee',
    externalId,
    title,
    imageUrl: node.imageUrl ?? null,
    canonicalUrl,
    price,
    originalPrice,
    platformDiscount,
    rating,
    sales,
    commissionRate,
    shopName: node.shopName ?? null,
    category: null,
    extra: {
      ...(shopId ? { shopId } : {}),
      ...(node.offerLink ? { offerLink: node.offerLink } : {}),
    },
  };
}

function runShopeeCall<T>(ctx: PlatformAccountContext, fn: () => Promise<T>): Promise<T> {
  if (ctx.skipRateLimit) return fn();
  return getLimiter('shopee').schedule(fn);
}

function mapSortType(sort?: string | null, hasKeyword = true): number {
  switch (sort) {
    case 'sales':
      return 2;
    case 'commission':
      return 5;
    case 'price_asc':
      return 3;
    case 'price_desc':
      return 4;
    default:
      return hasKeyword ? 1 : 5;
  }
}

export const shopeeAdapter: PlatformAdapter = {
  id: 'shopee',

  matchUrl(rawUrl: string): boolean {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return (
        host === 'shopee.com.br' ||
        host.endsWith('.shopee.com.br') ||
        host === 'shope.ee' ||
        host === 'shp.ee'
      );
    } catch {
      return false;
    }
  },

  parseUrl(rawUrl: string): ParsedPlatformUrl | null {
    try {
      const u = new URL(rawUrl);
      const host = u.hostname.toLowerCase();
      if (!host.includes('shopee.com.br')) return null;

      const pathname = u.pathname;

      // Pattern 1: /nome-do-produto-i.{shopId}.{itemId}
      const slugMatch = pathname.match(/-i\.(\d+)\.(\d+)/);
      if (slugMatch?.[1] && slugMatch[2]) {
        const shopId = slugMatch[1];
        const itemId = slugMatch[2];
        return {
          externalId: itemId,
          canonicalUrl: `https://shopee.com.br/product/${shopId}/${itemId}`,
          extra: { shopId, itemId },
        };
      }

      // Pattern 2: /product/{shopId}/{itemId}
      const productMatch = pathname.match(/\/product\/(\d+)\/(\d+)/);
      if (productMatch?.[1] && productMatch[2]) {
        const shopId = productMatch[1];
        const itemId = productMatch[2];
        return {
          externalId: itemId,
          canonicalUrl: `https://shopee.com.br/product/${shopId}/${itemId}`,
          extra: { shopId, itemId },
        };
      }

      // Pattern 3: /{loja}/{shopId}/{itemId}
      const storeMatch = pathname.match(/^\/[^/]+\/(\d+)\/(\d+)\/?$/);
      if (storeMatch?.[1] && storeMatch[2]) {
        const shopId = storeMatch[1];
        const itemId = storeMatch[2];
        return {
          externalId: itemId,
          canonicalUrl: `https://shopee.com.br/product/${shopId}/${itemId}`,
          extra: { shopId, itemId },
        };
      }

      return null;
    } catch {
      return null;
    }
  },

  async search(ctx: PlatformAccountContext, rule: SearchRuleInput): Promise<ProductInfo[]> {
    const { appId, secret } = getShopeeCreds(ctx);
    const keywords = rule.keywords.length > 0 ? rule.keywords.slice(0, 5) : [''];

    const nodesByKeyword = await Promise.all(
      keywords.map(async (kw) => {
        const trimmed = kw.trim();
        const listType = trimmed ? 0 : 1;
        const sortType = mapSortType(rule.sort, Boolean(trimmed));
        const query = `
          query {
            productOfferV2(
              keyword: ${JSON.stringify(trimmed)},
              listType: ${listType},
              sortType: ${sortType},
              page: 1,
              limit: 30
            ) {
              nodes {
                ${PRODUCT_OFFER_FIELDS}
              }
            }
          }
        `.replace(/\s+/g, ' ').trim();

        const data = await runShopeeCall(ctx, () =>
          shopeeGraphql<{ productOfferV2?: { nodes?: ShopeeProductNode[] } }>(appId, secret, query, {
            fetchImpl: ctx.fetchImpl,
          }),
        );

        return data.productOfferV2?.nodes ?? [];
      }),
    );

    const uniqueMap = new Map<string, ProductInfo>();
    for (const node of nodesByKeyword.flat()) {
      const mapped = mapShopeeNode(node);
      if (!mapped) continue;

      if (rule.minDiscount != null && (mapped.platformDiscount ?? 0) < rule.minDiscount) continue;
      if (rule.minPrice != null && mapped.price < rule.minPrice) continue;
      if (rule.maxPrice != null && mapped.price > rule.maxPrice) continue;
      if (rule.minRating != null && (mapped.rating ?? 0) < rule.minRating) continue;
      if (rule.minSales != null && (mapped.sales ?? 0) < rule.minSales) continue;
      if (rule.minCommission != null && (mapped.commissionRate ?? 0) < rule.minCommission) continue;

      if (!uniqueMap.has(mapped.externalId)) {
        uniqueMap.set(mapped.externalId, mapped);
      }
    }

    return Array.from(uniqueMap.values());
  },

  async resolveProduct(ctx: PlatformAccountContext, rawUrl: string): Promise<ProductInfo | null> {
    const parsed = this.parseUrl(rawUrl);
    if (!parsed) return null;

    const { appId, secret } = getShopeeCreds(ctx);
    const itemId = parsed.extra?.itemId ?? parsed.externalId;
    const shopId = parsed.extra?.shopId;

    const args = shopId
      ? `itemId: ${itemId}, shopId: ${shopId}, limit: 1`
      : `itemId: ${itemId}, limit: 1`;

    const query = `
      query {
        productOfferV2(${args}) {
          nodes {
            ${PRODUCT_OFFER_FIELDS}
          }
        }
      }
    `.replace(/\s+/g, ' ').trim();

    const data = await runShopeeCall(ctx, () =>
      shopeeGraphql<{ productOfferV2?: { nodes?: ShopeeProductNode[] } }>(appId, secret, query, {
        fetchImpl: ctx.fetchImpl,
      }),
    );

    const node = data.productOfferV2?.nodes?.[0];
    if (!node) return null;

    const mapped = mapShopeeNode(node);
    if (!mapped) return null;
    return {
      ...mapped,
      canonicalUrl: parsed.canonicalUrl,
    };
  },

  async buildAffiliateLink(
    ctx: PlatformAccountContext,
    canonicalUrl: string,
    opts: { subId?: string },
  ): Promise<string> {
    const { appId, secret } = getShopeeCreds(ctx);
    const cache = ctx.cache ?? getDefaultCache();
    const cleanSub = sanitizeShopeeSubId(opts.subId);
    const cacheKey = `ahub:aff:shopee:${ctx.workspaceId}:${canonicalUrl}:${cleanSub}`;

    const cached = await cache.get(cacheKey);
    if (cached) return cached;

    const subIds = cleanSub ? [cleanSub] : [];
    const inputStr = cleanSub
      ? `originUrl: ${JSON.stringify(canonicalUrl)}, subIds: ${JSON.stringify(subIds)}`
      : `originUrl: ${JSON.stringify(canonicalUrl)}`;

    const query = `
      mutation {
        generateShortLink(input: { ${inputStr} }) {
          shortLink
        }
      }
    `.replace(/\s+/g, ' ').trim();

    const data = await runShopeeCall(ctx, () =>
      shopeeGraphql<{ generateShortLink?: { shortLink?: string } }>(appId, secret, query, {
        fetchImpl: ctx.fetchImpl,
      }),
    );

    const shortLink = data.generateShortLink?.shortLink;
    if (!shortLink) {
      throw new Error('Shopee generateShortLink não retornou shortLink');
    }

    await cache.set(cacheKey, shortLink, 24 * 60 * 60);
    return shortLink;
  },

  async healthCheck(ctx: PlatformAccountContext): Promise<{ ok: boolean; message: string }> {
    try {
      const { appId, secret } = getShopeeCreds(ctx);
      const query = `
        query {
          productOfferV2(listType: 1, sortType: 5, page: 1, limit: 1) {
            nodes {
              itemId
            }
          }
        }
      `.replace(/\s+/g, ' ').trim();

      await runShopeeCall(ctx, () =>
        shopeeGraphql(appId, secret, query, { fetchImpl: ctx.fetchImpl }),
      );
      return { ok: true, message: 'Shopee Open API conectada com sucesso' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
