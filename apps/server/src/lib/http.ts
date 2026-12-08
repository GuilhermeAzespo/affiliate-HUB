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

export function isInterstitialRedirectUrl(rawUrl: string): boolean {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    return (
      pathname.startsWith('/gz/') ||
      pathname.startsWith('/account-verification') ||
      pathname.startsWith('/login') ||
      pathname.startsWith('/jms/') ||
      pathname.startsWith('/registration') ||
      pathname.startsWith('/security')
    );
  } catch {
    return false;
  }
}

function isUnresolvedShortener(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return (
      host === 'meli.la' ||
      host.endsWith('.meli.la') ||
      u.pathname.toLowerCase().startsWith('/sec/') ||
      isInterstitialRedirectUrl(rawUrl)
    );
  } catch {
    return false;
  }
}

export function extractHtmlRedirectUrl(html: string, baseUrl: string): string | null {
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of metaTags) {
    if (!/http-equiv\s*=\s*["']?refresh["']?/i.test(tag)) continue;
    const contentMatch = tag.match(
      /content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
    );
    const content = contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3];
    if (!content) continue;
    const refreshMatch = content.match(/^\s*(\d{1,2})\s*;\s*url\s*=\s*(.+?)\s*$/i);
    if (!refreshMatch) continue;
    const delaySec = Number(refreshMatch[1]);
    if (!Number.isFinite(delaySec) || delaySec > 15) continue;
    const rawTarget = (refreshMatch[2] ?? '')
      .replace(/^["']|["']$/g, '')
      .replace(/&amp;/gi, '&')
      .trim();
    if (!rawTarget) continue;
    try {
      const resolved = new URL(rawTarget, baseUrl).toString();
      if (
        resolved !== baseUrl &&
        /^https?:\/\//i.test(resolved) &&
        !isInterstitialRedirectUrl(resolved)
      ) {
        return resolved;
      }
    } catch {
      // ignore invalid URL
    }
  }

  const jsPatterns = [
    /(?:window\.)?location\.(?:replace|assign)\(\s*['"]((?:https?:\/\/|\/)[^'"]+)['"]\s*\)/i,
    /(?:window\.)?location(?:\.href)?\s*=\s*['"]((?:https?:\/\/|\/)[^'"]+)['"]/i,
  ];
  for (const re of jsPatterns) {
    const m = html.match(re);
    if (!m?.[1]) continue;
    const rawTarget = m[1].replace(/&amp;/gi, '&').trim();
    try {
      const resolved = new URL(rawTarget, baseUrl).toString();
      if (
        resolved !== baseUrl &&
        /^https?:\/\//i.test(resolved) &&
        !isInterstitialRedirectUrl(resolved)
      ) {
        return resolved;
      }
    } catch {
      // ignore invalid URL
    }
  }

  return null;
}

export async function expandUrl(
  rawUrl: string,
  options: ExpandUrlOptions = {},
): Promise<ExpandUrlResult> {
  const { cache, maxHops = 8, timeoutMs = 10_000, fetchImpl = globalThis.fetch } = options;
  const cacheKey = `ahub:expand:v3:${rawUrl}`;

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
    if (res.status >= 300 && res.status < 400 && location) {
      try {
        await res.body?.cancel();
      } catch {
        // ignore stream cancel errors
      }
      try {
        const nextUrl = new URL(location, current).toString();
        if (nextUrl === current) break;

        if (isInterstitialRedirectUrl(nextUrl)) {
          const nextU = new URL(nextUrl);
          const goParam = nextU.searchParams.get('go') ?? nextU.searchParams.get('redirect');
          if (
            isUnresolvedShortener(current) &&
            goParam &&
            /^https?:\/\//i.test(goParam) &&
            !isInterstitialRedirectUrl(goParam)
          ) {
            current = goParam;
            hops.push(current);
          }
          break;
        }

        current = nextUrl;
        hops.push(current);
        continue;
      } catch {
        break;
      }
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (res.status >= 200 && res.status < 300 && contentType.includes('text/html')) {
      try {
        const html = await res.text();
        const nextUrl = extractHtmlRedirectUrl(html.slice(0, 65_536), current);
        if (nextUrl && !hops.includes(nextUrl)) {
          current = nextUrl;
          hops.push(current);
          continue;
        }
      } catch {
        // ignore body read errors
      }
      break;
    }

    try {
      await res.body?.cancel();
    } catch {
      // ignore stream cancel errors
    }

    break;
  }

  const result: ExpandUrlResult = { finalUrl: current, hops };
  if (cache && current !== rawUrl) {
    await cache.set(cacheKey, JSON.stringify(result), EXPAND_TTL_SECONDS);
  }
  return result;
}
