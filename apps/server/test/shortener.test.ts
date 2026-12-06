import { describe, expect, it } from 'vitest';
import { maybeWrapShortLink } from '../src/domain/shortener.js';
import { MemoryCacheStore } from '../src/lib/cache.js';

function createMockDb() {
  const created: Array<{ code: string; targetUrl: string }> = [];
  const db = {
    shortLink: {
      findFirst: async () => null,
      create: async ({ data }: { data: { code: string; targetUrl: string } }) => {
        created.push(data);
        return data;
      },
    },
  };
  return { db: db as never, created };
}

describe('shortener (/r/:code)', () => {
  it('NUNCA encurta links do Mercado Livre mesmo com useShortener=true', async () => {
    const { db, created } = createMockDb();
    const mlUrl = 'https://www.mercadolivre.com.br/p/MLB123?matt_word=x&matt_tool=1';
    const result = await maybeWrapShortLink(db, {
      platform: 'mercadolivre',
      targetUrl: mlUrl,
      offerId: 'o1',
      channelId: 'c1',
      useShortener: true,
      publicUrl: 'https://hub.seudominio.com/',
      cache: new MemoryCacheStore(),
    });

    expect(result).toBe(mlUrl);
    expect(created).toHaveLength(0);
  });

  it('gera /r/:code para Shopee/KaBuM!/Amazon quando useShortener=true e PUBLIC_URL configurado', async () => {
    const { db, created } = createMockDb();
    const result = await maybeWrapShortLink(db, {
      platform: 'amazon',
      targetUrl: 'https://www.amazon.com.br/dp/B0CFP6L2Z8?tag=meutag-20',
      offerId: 'o2',
      channelId: 'c1',
      useShortener: true,
      publicUrl: 'https://hub.seudominio.com/',
      cache: new MemoryCacheStore(),
    });

    expect(result).toMatch(/^https:\/\/hub\.seudominio\.com\/r\/[0-9A-Za-z]{7}$/);
    expect(created).toHaveLength(1);
  });
});
