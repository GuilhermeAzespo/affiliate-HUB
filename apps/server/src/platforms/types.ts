import type { Platform } from '@ahub/shared';
import type { CacheStore } from '../lib/cache.js';
import type { FetchLike } from '../lib/http.js';

export interface PlatformAccountContext {
  workspaceId: string;
  config: Record<string, unknown>;
  credentials: Record<string, unknown>;
  cache?: CacheStore;
  fetchImpl?: FetchLike;
  skipRateLimit?: boolean;
  /**
   * Token OAuth da API oficial da plataforma (hoje só Mercado Livre).
   * Retorna null quando a API não está conectada — o adapter usa o modo sem API.
   */
  getAccessToken?: () => Promise<string | null>;
  /**
   * Quando true, o adapter NÃO cai para raspagem de HTML se a API falhar.
   * Usado em rotinas periódicas (watchlist), onde raspar repetidamente gera bloqueio.
   */
  apiOnly?: boolean;
}

export interface ProductInfo {
  platform: Platform;
  externalId: string;
  title: string;
  imageUrl?: string | null;
  canonicalUrl: string;
  price: number;
  originalPrice?: number | null;
  platformDiscount?: number | null;
  rating?: number | null;
  sales?: number | null;
  commissionRate?: number | null;
  shopName?: string | null;
  category?: string | null;
  extra?: Record<string, unknown>;
}

export interface SearchRuleInput {
  keywords: string[];
  minDiscount?: number | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  minRating?: number | null;
  minSales?: number | null;
  minCommission?: number | null;
  sort?: string | null;
}

export interface ParsedPlatformUrl {
  externalId: string;
  canonicalUrl: string;
  extra?: Record<string, string>;
}

export interface PlatformAdapter {
  readonly id: Platform;
  matchUrl(url: string): boolean;
  parseUrl(url: string): ParsedPlatformUrl | null;
  resolveProduct(ctx: PlatformAccountContext, url: string): Promise<ProductInfo | null>;
  buildAffiliateLink(
    ctx: PlatformAccountContext,
    canonicalUrl: string,
    opts: { subId?: string },
  ): Promise<string>;
  search?(ctx: PlatformAccountContext, rule: SearchRuleInput): Promise<ProductInfo[]>;
  healthCheck(ctx: PlatformAccountContext): Promise<{ ok: boolean; message: string }>;
}
