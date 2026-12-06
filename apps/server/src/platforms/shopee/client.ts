import crypto from 'node:crypto';
import { fetchWithTimeout, type FetchLike } from '../../lib/http.js';

export const SHOPEE_GRAPHQL_URL = 'https://open-api.affiliate.shopee.com.br/graphql';

export function buildShopeeSignature(
  appId: string,
  secret: string,
  timestamp: number,
  payload: string,
): string {
  const baseStr = `${appId}${timestamp}${payload}${secret}`;
  return crypto.createHash('sha256').update(baseStr).digest('hex');
}

export interface ShopeeGraphqlOptions {
  timestamp?: number;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export async function shopeeGraphql<T = unknown>(
  appId: string,
  secret: string,
  query: string,
  options: ShopeeGraphqlOptions = {},
): Promise<T> {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ query });
  const signature = buildShopeeSignature(appId, secret, timestamp, payload);

  const res = await fetchWithTimeout(SHOPEE_GRAPHQL_URL, {
    method: 'POST',
    timeoutMs: options.timeoutMs ?? 15_000,
    fetchImpl: options.fetchImpl,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`,
    },
    body: payload,
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Shopee HTTP ${res.status}: ${text.slice(0, 300)}`);
  }

  let parsed: {
    data?: T;
    errors?: Array<{ message?: string }>;
    errcode?: number;
    message?: string;
    debug_info?: string;
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new Error(`Shopee retornou JSON inválido: ${text.slice(0, 200)}`);
  }

  if (parsed.errcode && parsed.errcode !== 0) {
    throw new Error(
      `Shopee API error ${parsed.errcode}: ${parsed.debug_info ?? parsed.message ?? ''}`.trim(),
    );
  }

  if (parsed.errors && parsed.errors.length > 0) {
    const msgs = parsed.errors.map((e) => e.message ?? 'erro desconhecido').join('; ');
    throw new Error(`Shopee GraphQL errors: ${msgs}`);
  }

  if (!parsed.data) {
    throw new Error('Shopee GraphQL retornou resposta sem campo data');
  }

  return parsed.data;
}
