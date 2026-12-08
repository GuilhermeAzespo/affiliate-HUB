/**
 * Cliente da API oficial do Mercado Livre (developers.mercadolivre.com.br).
 *
 * Usado para obter dados de produto (título, preço, imagem) sem raspar HTML.
 * A autenticação é OAuth 2.0 (authorization code + PKCE), com renovação automática
 * do access token (validade ~6h). O refresh token do ML é de uso único: cada renovação
 * devolve um novo, que precisa ser persistido imediatamente.
 */
import { createHash, randomBytes } from 'node:crypto';
import { fetchWithTimeout, type FetchLike } from '../../lib/http.js';
import { getLimiter } from '../../lib/limiters.js';
import type { ProductInfo } from '../types.js';

export const ML_API_BASE = 'https://api.mercadolibre.com';
export const ML_AUTH_URL = 'https://auth.mercadolivre.com.br/authorization';

/** Margem para renovar o token antes de expirar. */
const REFRESH_MARGIN_MS = 10 * 60 * 1000;

export interface MlAppCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface MlTokenSet {
  accessToken: string;
  refreshToken: string;
  /** epoch ms */
  expiresAt: number;
  userId: string;
}

export class MlApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'MlApiError';
  }
}

// ---------------------------------------------------------------------------
// OAuth
// ---------------------------------------------------------------------------

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function buildAuthorizationUrl(
  app: Pick<MlAppCredentials, 'clientId' | 'redirectUri'>,
  state: string,
  codeChallenge: string,
): string {
  const u = new URL(ML_AUTH_URL);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', app.clientId);
  u.searchParams.set('redirect_uri', app.redirectUri);
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

interface RawTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user_id?: number | string;
  message?: string;
  error?: string;
  error_description?: string;
}

async function postToken(
  body: Record<string, string>,
  fetchImpl?: FetchLike,
): Promise<MlTokenSet> {
  const res = await fetchWithTimeout(`${ML_API_BASE}/oauth/token`, {
    method: 'POST',
    fetchImpl,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body).toString(),
  });

  const json = (await res.json().catch(() => ({}))) as RawTokenResponse;
  if (!res.ok || !json.access_token) {
    const detail = json.message || json.error_description || json.error || `HTTP ${res.status}`;
    throw new MlApiError(res.status, `Mercado Livre recusou o token: ${detail}`, json.error);
  }
  if (!json.refresh_token) {
    throw new MlApiError(
      res.status,
      'O Mercado Livre não devolveu refresh_token. No seu app em developers.mercadolivre.com.br, marque "Refresh Token" em Fluxos OAuth (antigo escopo offline_access) e conecte de novo.',
    );
  }

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in ?? 21_600) * 1000,
    userId: String(json.user_id ?? ''),
  };
}

export function exchangeAuthorizationCode(
  app: MlAppCredentials,
  code: string,
  codeVerifier: string,
  fetchImpl?: FetchLike,
): Promise<MlTokenSet> {
  return postToken(
    {
      grant_type: 'authorization_code',
      client_id: app.clientId,
      client_secret: app.clientSecret,
      code,
      redirect_uri: app.redirectUri,
      code_verifier: codeVerifier,
    },
    fetchImpl,
  );
}

export function refreshAccessToken(
  app: Pick<MlAppCredentials, 'clientId' | 'clientSecret'>,
  refreshToken: string,
  fetchImpl?: FetchLike,
): Promise<MlTokenSet> {
  return postToken(
    {
      grant_type: 'refresh_token',
      client_id: app.clientId,
      client_secret: app.clientSecret,
      refresh_token: refreshToken,
    },
    fetchImpl,
  );
}

export function tokenNeedsRefresh(token: Pick<MlTokenSet, 'expiresAt'>, now = Date.now()): boolean {
  return token.expiresAt - now < REFRESH_MARGIN_MS;
}

// ---------------------------------------------------------------------------
// Chamadas autenticadas
// ---------------------------------------------------------------------------

export interface MlApiClientOptions {
  accessToken: string;
  fetchImpl?: FetchLike;
  skipRateLimit?: boolean;
}

async function apiGet<T>(path: string, opts: MlApiClientOptions): Promise<T> {
  const run = async () => {
    const res = await fetchWithTimeout(`${ML_API_BASE}${path}`, {
      fetchImpl: opts.fetchImpl,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${opts.accessToken}`,
      },
    });
    const json = (await res.json().catch(() => null)) as
      | (T & { message?: string; error?: string })
      | null;
    if (!res.ok) {
      throw new MlApiError(
        res.status,
        json?.message || json?.error || `HTTP ${res.status} em ${path}`,
        json?.error,
      );
    }
    return json as T;
  };
  return opts.skipRateLimit ? run() : getLimiter('mercadolivreApi').schedule(run);
}

export interface MlUser {
  id: number;
  nickname: string;
  site_id?: string;
}

export function getMe(opts: MlApiClientOptions): Promise<MlUser> {
  return apiGet<MlUser>('/users/me', opts);
}

interface MlPicture {
  secure_url?: string;
  url?: string;
}

export interface MlItemBody {
  id: string;
  title?: string;
  price?: number | null;
  original_price?: number | null;
  base_price?: number | null;
  status?: string;
  permalink?: string;
  thumbnail?: string;
  secure_thumbnail?: string;
  pictures?: MlPicture[];
  category_id?: string;
  catalog_product_id?: string | null;
  sold_quantity?: number;
}

interface MlSalePrice {
  amount?: number | null;
  regular_amount?: number | null;
}

export interface MlCatalogProduct {
  id: string;
  name?: string;
  permalink?: string;
  pictures?: MlPicture[];
  buy_box_winner?: {
    item_id?: string;
    price?: number | null;
    original_price?: number | null;
    category_id?: string;
  } | null;
}

const ITEM_ATTRIBUTES = [
  'id',
  'title',
  'price',
  'original_price',
  'base_price',
  'status',
  'permalink',
  'thumbnail',
  'secure_thumbnail',
  'pictures',
  'category_id',
  'catalog_product_id',
  'sold_quantity',
].join(',');

/** Busca até 20 itens (MLB...) por chamada. Itens com erro individual são ignorados. */
export async function getItems(ids: string[], opts: MlApiClientOptions): Promise<MlItemBody[]> {
  const out: MlItemBody[] = [];
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    const rows = await apiGet<Array<{ code: number; body: MlItemBody }>>(
      `/items?ids=${chunk.map(encodeURIComponent).join(',')}&attributes=${ITEM_ATTRIBUTES}`,
      opts,
    );
    for (const row of rows) {
      if (row.code === 200 && row.body?.id) out.push(row.body);
    }
  }
  return out;
}

/**
 * Preço de venda vigente (inclui promoções). Em vários anúncios o campo `price`
 * do item não reflete a promoção ativa; por isso consultamos este endpoint quando possível.
 */
export async function getItemSalePrice(
  itemId: string,
  opts: MlApiClientOptions,
): Promise<MlSalePrice | null> {
  try {
    return await apiGet<MlSalePrice>(
      `/items/${encodeURIComponent(itemId)}/sale_price?context=channel_marketplace`,
      opts,
    );
  } catch {
    return null;
  }
}

export function getCatalogProduct(
  productId: string,
  opts: MlApiClientOptions,
): Promise<MlCatalogProduct> {
  return apiGet<MlCatalogProduct>(`/products/${encodeURIComponent(productId)}`, opts);
}

// ---------------------------------------------------------------------------
// Busca
// ---------------------------------------------------------------------------

export interface MlSiteSearchResult {
  id: string;
  title?: string;
  price?: number | null;
  original_price?: number | null;
  permalink?: string;
  thumbnail?: string;
  sold_quantity?: number;
  category_id?: string;
  catalog_product_id?: string | null;
}

/** Busca de anúncios no site MLB. O ML pode recusar (403) para alguns apps. */
export async function searchSiteItems(
  query: string,
  opts: MlApiClientOptions,
  limit = 50,
): Promise<MlSiteSearchResult[]> {
  const res = await apiGet<{ results?: MlSiteSearchResult[] }>(
    `/sites/MLB/search?q=${encodeURIComponent(query)}&limit=${Math.min(limit, 50)}`,
    opts,
  );
  return res.results ?? [];
}

export interface MlCatalogSearchResult {
  id: string;
  name?: string;
  status?: string;
}

/** Busca no catálogo de produtos (sem preço — o preço vem depois por /products/{id}). */
export async function searchCatalogProducts(
  query: string,
  opts: MlApiClientOptions,
  limit = 20,
): Promise<MlCatalogSearchResult[]> {
  const res = await apiGet<{ results?: MlCatalogSearchResult[] }>(
    `/products/search?status=active&site_id=MLB&q=${encodeURIComponent(query)}&limit=${Math.min(limit, 50)}`,
    opts,
  );
  return res.results ?? [];
}

// ---------------------------------------------------------------------------
// Mapeamento → ProductInfo
// ---------------------------------------------------------------------------

export function mapMlSearchResultToProduct(
  r: MlSiteSearchResult,
  canonicalUrl: string,
  externalId: string,
): ProductInfo {
  const price = Number(r.price ?? 0) || 0;
  const originalPrice =
    r.original_price != null && Number(r.original_price) > price ? Number(r.original_price) : null;
  return {
    platform: 'mercadolivre',
    externalId,
    title: r.title?.trim() || 'Produto Mercado Livre',
    imageUrl: toHttps(r.thumbnail)?.replace(/-I\.(jpg|webp)$/i, '-O.$1') ?? null,
    canonicalUrl,
    price,
    originalPrice,
    platformDiscount: discountOf(price, originalPrice),
    sales: typeof r.sold_quantity === 'number' ? r.sold_quantity : null,
    category: r.category_id ?? null,
    shopName: 'Mercado Livre',
    extra: { source: 'ml_api_search' },
  };
}

function toHttps(url: string | undefined | null): string | null {
  if (!url) return null;
  return url.replace(/^http:\/\//i, 'https://');
}

function bestPicture(pictures: MlPicture[] | undefined, fallback?: string | null): string | null {
  const first = pictures?.[0];
  return toHttps(first?.secure_url || first?.url || fallback || null);
}

function discountOf(price: number, original: number | null): number | null {
  return original && price > 0 && original > price
    ? Math.round((1 - price / original) * 100)
    : null;
}

export function mapMlItemToProduct(
  item: MlItemBody,
  canonicalUrl: string,
  salePrice?: MlSalePrice | null,
): ProductInfo {
  const price = Number(salePrice?.amount ?? item.price ?? 0) || 0;
  const rawOriginal = salePrice?.regular_amount ?? item.original_price ?? null;
  const originalPrice = rawOriginal != null && Number(rawOriginal) > price ? Number(rawOriginal) : null;

  return {
    platform: 'mercadolivre',
    externalId: item.id,
    title: item.title?.trim() || 'Produto Mercado Livre',
    imageUrl: bestPicture(item.pictures, item.secure_thumbnail || item.thumbnail),
    canonicalUrl,
    price,
    originalPrice,
    platformDiscount: discountOf(price, originalPrice),
    sales: typeof item.sold_quantity === 'number' ? item.sold_quantity : null,
    category: item.category_id ?? null,
    shopName: 'Mercado Livre',
    extra: {
      source: 'ml_api',
      ...(item.status && item.status !== 'active' ? { inactive: true, status: item.status } : {}),
    },
  };
}

export function mapMlCatalogToProduct(
  product: MlCatalogProduct,
  canonicalUrl: string,
): ProductInfo {
  const winner = product.buy_box_winner ?? null;
  const price = Number(winner?.price ?? 0) || 0;
  const originalPrice =
    winner?.original_price != null && Number(winner.original_price) > price
      ? Number(winner.original_price)
      : null;

  return {
    platform: 'mercadolivre',
    externalId: product.id,
    title: product.name?.trim() || 'Produto Mercado Livre',
    imageUrl: bestPicture(product.pictures),
    canonicalUrl,
    price,
    originalPrice,
    platformDiscount: discountOf(price, originalPrice),
    category: winner?.category_id ?? null,
    shopName: 'Mercado Livre',
    extra: {
      source: 'ml_api',
      ...(winner?.item_id ? { buyBoxItemId: winner.item_id } : {}),
      ...(price <= 0 ? { partial: true, noBuyBox: true } : {}),
    },
  };
}
