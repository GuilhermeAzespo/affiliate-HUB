import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryCacheStore } from '../src/lib/cache.js';
import {
  aliExpressAdapter,
  buildAliExpressSignature,
  parseAliExpressLinkResponse,
} from '../src/platforms/aliexpress/adapter.js';
import {
  amazonAdapter,
  parseAmazonProductHtml,
} from '../src/platforms/amazon/adapter.js';
import {
  magaluAdapter,
  normalizeMagaluStoreSlug,
  parseMagaluProductHtml,
} from '../src/platforms/magalu/adapter.js';

const fixturesDir = path.resolve(import.meta.dirname, 'fixtures');

describe('Amazon Associados adapter', () => {
  it('interpreta vários formatos de URL Amazon com ASIN', () => {
    expect(
      amazonAdapter.parseUrl('https://www.amazon.com.br/Kindle-Paperwhite/dp/B0CFP6L2Z8?ref=x'),
    ).toEqual({
      externalId: 'B0CFP6L2Z8',
      canonicalUrl: 'https://www.amazon.com.br/dp/B0CFP6L2Z8',
    });

    expect(
      amazonAdapter.parseUrl('https://www.amazon.com.br/-/pt/dp/b0cfp6l2z8/ref=sr_1_1'),
    ).toEqual({
      externalId: 'B0CFP6L2Z8',
      canonicalUrl: 'https://www.amazon.com.br/dp/B0CFP6L2Z8',
    });

    expect(
      amazonAdapter.parseUrl('https://www.amazon.com.br/gp/product/B0CFP6L2Z8'),
    )?.toMatchObject({ externalId: 'B0CFP6L2Z8' });
  });

  it('extrai título, imagem, preço e preço original do HTML da Amazon', () => {
    const html = fs.readFileSync(path.join(fixturesDir, 'amazon-product.html'), 'utf8');
    const info = parseAmazonProductHtml(
      html,
      'B0CFP6L2Z8',
      'https://www.amazon.com.br/dp/B0CFP6L2Z8',
    )!;
    expect(info.title).toContain('Kindle Paperwhite');
    expect(info.price).toBe(749);
    expect(info.originalPrice).toBe(899);
    expect(info.platformDiscount).toBe(17);
  });

  it('monta link de afiliado Amazon com ?tag=', async () => {
    const link = await amazonAdapter.buildAffiliateLink(
      {
        workspaceId: 'ws1',
        config: { associateTag: 'meutag-20' },
        credentials: {},
      },
      'https://www.amazon.com.br/dp/B0CFP6L2Z8?utm=foo',
      {},
    );
    expect(link).toBe('https://www.amazon.com.br/dp/B0CFP6L2Z8?tag=meutag-20');
  });
});

describe('Parceiro Magalu adapter', () => {
  it('interpreta URLs magazineluiza e magazinevoce removendo prefixo da loja', () => {
    expect(normalizeMagaluStoreSlug('ofertas')).toBe('magazineofertas');
    expect(normalizeMagaluStoreSlug('magazineofertas')).toBe('magazineofertas');

    const p1 = magaluAdapter.parseUrl(
      'https://www.magazinevoce.com.br/magazineoutro/smart-tv-50-lg/p/234567800/et/tvs/',
    );
    expect(p1).toEqual({
      externalId: '234567800',
      canonicalUrl: 'https://www.magazineluiza.com.br/smart-tv-50-lg/p/234567800/et/tvs/',
    });
  });

  it('extrai produto Magalu via JSON-LD e gera link magazinevoce', async () => {
    const html = fs.readFileSync(path.join(fixturesDir, 'magalu-product.html'), 'utf8');
    const info = parseMagaluProductHtml(
      html,
      '234567800',
      'https://www.magazineluiza.com.br/smart-tv-50-lg/p/234567800/et/tvs/',
    )!;
    expect(info.title).toBe('Smart TV 50 4K UHD LG ThinQ AI');
    expect(info.price).toBe(2199.9);

    const aff = await magaluAdapter.buildAffiliateLink(
      {
        workspaceId: 'ws1',
        config: { storeSlug: 'minhaloja' },
        credentials: {},
      },
      info.canonicalUrl,
      {},
    );
    expect(aff).toBe(
      'https://www.magazinevoce.com.br/magazineminhaloja/smart-tv-50-lg/p/234567800/et/tvs/',
    );
  });
});

describe('AliExpress Portals adapter', () => {
  it('interpreta URL AliExpress e calcula assinatura HMAC-SHA256 determinística', () => {
    expect(
      aliExpressAdapter.parseUrl('https://pt.aliexpress.com/item/1005006123456789.html?spm=a2g0o'),
    ).toEqual({
      externalId: '1005006123456789',
      canonicalUrl: 'https://pt.aliexpress.com/item/1005006123456789.html',
    });

    const params = {
      method: 'aliexpress.affiliate.link.generate',
      app_key: '12345',
      timestamp: '1700000000000',
    };
    const expected = crypto
      .createHmac('sha256', 'sec')
      .update('app_key12345methodaliexpress.affiliate.link.generatetimestamp1700000000000')
      .digest('hex')
      .toUpperCase();
    expect(buildAliExpressSignature(params, 'sec')).toBe(expected);
  });

  it('lê promotion_link do JSON da API e gera link via mock fetch com cache', async () => {
    const fixture = JSON.parse(
      fs.readFileSync(path.join(fixturesDir, 'aliexpress-link.json'), 'utf8'),
    );
    expect(parseAliExpressLinkResponse(fixture)).toBe('https://s.click.aliexpress.com/e/_DmMock123');

    let calls = 0;
    const fetchMock: typeof fetch = async () => {
      calls++;
      return new Response(JSON.stringify(fixture), { status: 200 });
    };

    const ctx = {
      workspaceId: 'ws1',
      config: { trackingId: 'meu_track' },
      credentials: { appKey: '123', appSecret: 'sec' },
      cache: new MemoryCacheStore(),
      fetchImpl: fetchMock,
      skipRateLimit: true,
    };

    const l1 = await aliExpressAdapter.buildAffiliateLink(
      ctx,
      'https://pt.aliexpress.com/item/1005006123456789.html',
      {},
    );
    const l2 = await aliExpressAdapter.buildAffiliateLink(
      ctx,
      'https://pt.aliexpress.com/item/1005006123456789.html',
      {},
    );

    expect(l1).toBe('https://s.click.aliexpress.com/e/_DmMock123');
    expect(l2).toBe('https://s.click.aliexpress.com/e/_DmMock123');
    expect(calls).toBe(1);
  });
});
