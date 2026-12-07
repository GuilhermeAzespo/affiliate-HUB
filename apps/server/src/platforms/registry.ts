import type { Platform } from '@ahub/shared';
import type { CacheStore } from '../lib/cache.js';
import { expandUrl, type FetchLike } from '../lib/http.js';
import { aliExpressAdapter } from './aliexpress/adapter.js';
import { amazonAdapter } from './amazon/adapter.js';
import { kabumAdapter } from './kabum/adapter.js';
import { magaluAdapter } from './magalu/adapter.js';
import { mercadoLivreAdapter } from './mercadolivre/adapter.js';
import { shopeeAdapter } from './shopee/adapter.js';
import type { PlatformAdapter } from './types.js';

const ADAPTERS: Partial<Record<Platform, PlatformAdapter>> = {
  shopee: shopeeAdapter,
  kabum: kabumAdapter,
  mercadolivre: mercadoLivreAdapter,
  amazon: amazonAdapter,
  magalu: magaluAdapter,
  aliexpress: aliExpressAdapter,
};

const SHORTENER_HOSTS = new Set([
  'shope.ee',
  's.shopee.com.br',
  'shp.ee',
  'meli.la',
  'tidd.ly',
  'amzn.to',
  'a.co',
  'bit.ly',
  'tinyurl.com',
  'divulgador.magalu.com',
  's.click.aliexpress.com',
]);

function isShortenerUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (SHORTENER_HOSTS.has(host)) return true;
    if (host.includes('mercadolivre.com') && u.pathname.startsWith('/sec/')) return true;
    return false;
  } catch {
    return false;
  }
}

export function getAdapter(platform: Platform): PlatformAdapter | null {
  return ADAPTERS[platform] ?? null;
}

export function listAdapters(): PlatformAdapter[] {
  return Object.values(ADAPTERS).filter((a): a is PlatformAdapter => Boolean(a));
}

export async function findAdapterForUrl(
  rawUrl: string,
  opts: { cache?: CacheStore; fetchImpl?: FetchLike } = {},
): Promise<{ adapter: PlatformAdapter; resolvedUrl: string } | null> {
  const adapters = listAdapters();

  let hopsToCheck: string[] = [rawUrl];
  if (isShortenerUrl(rawUrl)) {
    const expanded = await expandUrl(rawUrl, opts);
    hopsToCheck = [...expanded.hops].reverse();
  }

  for (const candidate of hopsToCheck) {
    for (const adapter of adapters) {
      if (adapter.matchUrl(candidate) && adapter.parseUrl(candidate)) {
        return { adapter, resolvedUrl: candidate };
      }
    }
  }

  // Caso não tenha sido detectado como shortener antes, tenta expandir uma vez
  if (!isShortenerUrl(rawUrl)) {
    const expanded = await expandUrl(rawUrl, opts);
    for (let i = expanded.hops.length - 1; i >= 0; i--) {
      const candidate = expanded.hops[i]!;
      for (const adapter of adapters) {
        if (adapter.matchUrl(candidate) && adapter.parseUrl(candidate)) {
          return { adapter, resolvedUrl: candidate };
        }
      }
    }
  }

  return null;
}
