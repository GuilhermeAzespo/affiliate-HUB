import { getRedis } from './redis.js';

export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export class RedisCacheStore implements CacheStore {
  async get(key: string): Promise<string | null> {
    return getRedis().get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await getRedis().set(key, value, 'EX', ttlSeconds);
  }

  async del(key: string): Promise<void> {
    await getRedis().del(key);
  }
}

export class MemoryCacheStore implements CacheStore {
  private readonly store = new Map<string, { value: string; expiresAt: number }>();

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }
}

let defaultCache: CacheStore | null = null;

export function getDefaultCache(): CacheStore {
  if (!defaultCache) {
    defaultCache = new RedisCacheStore();
  }
  return defaultCache;
}
