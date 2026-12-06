import type { CacheStore } from './cache.js';

export const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export type FetchLike = typeof globalThis.fetch;

export interface FetchTimeoutOptions extends RequestInit {
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

export async function fetchWithTimeout(
  url: string,
  options: FetchTimeoutOptions = {},
): Promise<Response> {
  const { timeoutMs = 15_000, fetchImpl = globalThis.fetch, headers, ...rest } = options;

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has('user-agent')) {
    mergedHeaders.set('user-agent', DESKTOP_USER_AGENT);
  }

  return fetchImpl(url, {
    ...rest,
    headers: mergedHeaders,
    signal: options.signal ?? AbortSignal.timeout(timeoutMs),
  });
}

export interface ExpandUrlOptions {
  cache?: CacheStore;
  maxHops?: number;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

export interface ExpandUrlResult {
  finalUrl: string;
  hops: string[];
}

const EXPAND_TTL_SECONDS = 24 * 60 * 60;

export async function expandUrl(
  rawUrl: string,
  options: ExpandUrlOptions = {},
): Promise<ExpandUrlResult> {
  const { cache, maxHops = 5, timeoutMs = 10_000, fetchImpl = globalThis.fetch } = options;
  const cacheKey = `ahub:expand:${rawUrl}`;

  if (cache) {
    const cached = await cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as ExpandUrlResult;
      } catch {
        // ignore corrupted cache entry
      }
    }
  }

  let current = rawUrl;
  const hops: string[] = [rawUrl];

  for (let i = 0; i < maxHops; i++) {
    let res: Response;
    try {
      res = await fetchWithTimeout(current, {
        method: 'GET',
        redirect: 'manual',
        timeoutMs,
        fetchImpl,
      });
    } catch {
      break;
    }

    const location = res.headers.get('location');
    try {
      await res.body?.cancel();
    } catch {
      // ignore stream cancel errors
    }

    if (res.status >= 300 && res.status < 400 && location) {
      try {
        const nextUrl = new URL(location, current).toString();
        if (nextUrl === current) break;
        current = nextUrl;
        hops.push(current);
        continue;
      } catch {
        break;
      }
    }

    break;
  }

  const result: ExpandUrlResult = { finalUrl: current, hops };
  if (cache && current !== rawUrl) {
    await cache.set(cacheKey, JSON.stringify(result), EXPAND_TTL_SECONDS);
  }
  return result;
}
