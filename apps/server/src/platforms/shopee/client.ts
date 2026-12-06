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
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export function isShopeeSystemError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\[10000\]|System Error|Shopee API error 10000|Shopee HTTP (?:429|5\d\d)/i.test(msg);
}

function isRetryableNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError' || err.name === 'TypeError') return true;
  return /fetch failed|timeout|timed out|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket/i.test(err.message);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function shopeeGraphql<T = unknown>(
  appId: string,
  secret: string,
  query: string,
  options: ShopeeGraphqlOptions = {},
): Promise<T> {
  const cleanAppId = appId.replace(/\s+/g, '');
  const cleanSecret = secret.replace(/\s+/g, '');
  const payload = JSON.stringify({ query });
  const maxRetries = options.maxRetries ?? 2;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? (options.fetchImpl ? 10 : 1500);

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
    const signature = buildShopeeSignature(cleanAppId, cleanSecret, timestamp, payload);

    try {
      const res = await fetchWithTimeout(SHOPEE_GRAPHQL_URL, {
        method: 'POST',
        timeoutMs: options.timeoutMs ?? 15_000,
        fetchImpl: options.fetchImpl,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `SHA256 Credential=${cleanAppId},Timestamp=${timestamp},Signature=${signature}`,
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
    } catch (err) {
      lastError = err;
      const shouldRetry = isShopeeSystemError(err) || isRetryableNetworkError(err);
      if (shouldRetry && attempt < maxRetries) {
        await delay(retryBaseDelayMs * Math.pow(2, attempt));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
