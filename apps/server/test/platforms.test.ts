import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryCacheStore } from '../src/lib/cache.js';
import { expandUrl } from '../src/lib/http.js';
import { findAdapterForUrl } from '../src/platforms/registry.js';
import {
  buildAwinFallbackLink,
  kabumAdapter,
  mapKabumItem,
} from '../src/platforms/kabum/adapter.js';
import {
  extractAffiliateParams,
  mercadoLivreAdapter,
  parseMlProductHtml,
  parseMlSocialHtml,
} from '../src/platforms/mercadolivre/adapter.js';
import {
  mapShopeeNode,
  sanitizeShopeeSubId,
  shopeeAdapter,
} from '../src/platforms/shopee/adapter.js';
import { buildShopeeSignature, shopeeGraphql } from '../src/platforms/shopee/client.js';

const fixturesDir = path.resolve(import.meta.dirname, 'fixtures');

describe('parseUrl das plataformas', () => {
  it('interpreta múltiplos formatos de URL da Shopee', () => {
    const p1 = shopeeAdapter.parseUrl(
      'https://shopee.com.br/Fone-Bluetooth-TWS-i.987654.2345678901?sp_atk=abc',
    );
    expect(p1).toEqual({
      externalId: '2345678901',
      canonicalUrl: 'https://shopee.com.br/product/987654/2345678901',
      extra: { shopId: '987654', itemId: '2345678901' },
    });

    const p2 = shopeeAdapter.parseUrl('https://shopee.com.br/product/112233/9988776655');
    expect(p2?.externalId).toBe('9988776655');

    const p3 = shopeeAdapter.parseUrl('https://shopee.com.br/lojatech/555666/777888999');
    expect(p3).toEqual({
      externalId: '777888999',
      canonicalUrl: 'https://shopee.com.br/product/555666/777888999',
      extra: { shopId: '555666', itemId: '777888999' },
    });
  });

  it('interpreta URLs da KaBuM!', () => {
    const k1 = kabumAdapter.parseUrl(
      'https://www.kabum.com.br/produto/512345/ssd-kingston-nv2-1tb?utm_source=x',
    );
    expect(k1).toEqual({
      externalId: '512345',
      canonicalUrl: 'https://www.kabum.com.br/produto/512345/ssd-kingston-nv2-1tb',
    });

    const k2 = kabumAdapter.parseUrl('https://www.kabum.com.br/produto/512345');
    expect(k2).toEqual({
      externalId: '512345',
      canonicalUrl: 'https://www.kabum.com.br/produto/512345',
    });
  });

  it('interpreta múltiplos formatos de URL do Mercado Livre e remove query/hash', () => {
    const m1 = mercadoLivreAdapter.parseUrl(
      'https://www.mercadolivre.com.br/notebook-gamer/p/MLB27491023?pdp_filters=x#reco',
    );
    expect(m1).toEqual({
      externalId: 'MLB27491023',
      canonicalUrl: 'https://www.mercadolivre.com.br/notebook-gamer/p/MLB27491023',
    });

    const m2 = mercadoLivreAdapter.parseUrl(
      'https://produto.mercadolivre.com.br/MLB-3918273645-ssd-nvme-_JM?matt_word=old',
    );
    expect(m2).toEqual({
      externalId: 'MLB3918273645',
      canonicalUrl: 'https://produto.mercadolivre.com.br/MLB-3918273645-ssd-nvme-_JM',
    });
  });
});

describe('Shopee adapter', () => {
  it('calcula assinatura SHA256 exatamente conforme especificação', () => {
    const sig = buildShopeeSignature('123456', 'mysecret', 1700000000, '{"query":"{a}"}');
    expect(sig).toBe('8786b11cf666b1a6a2556613110a995df5e302c1e25f2082af4e36fa53a6decc');
  });

  it('mapeia preço e desconto real (sem usar comissão como desconto e sem dividir >10000 por 100k)', () => {
    const fixture = JSON.parse(
      fs.readFileSync(path.join(fixturesDir, 'shopee-offer.json'), 'utf8'),
    ) as { data: { productOfferV2: { nodes: Array<Record<string, unknown>> } } };

    const [n1, n2] = fixture.data.productOfferV2.nodes;
    const p1 = mapShopeeNode(n1 as never)!;
    expect(p1.price).toBe(129.9);
    expect(p1.platformDiscount).toBe(25);
    expect(p1.originalPrice).toBe(173.2);
    expect(p1.commissionRate).toBe(0.12);

    const p2 = mapShopeeNode(n2 as never)!;
    expect(p2.price).toBe(11500);
    expect(p2.platformDiscount).toBeNull();
    expect(p2.originalPrice).toBeNull();
  });

  it('sanitiza subId e gera link curto com cache', async () => {
    expect(sanitizeShopeeSubId('grupo_vip-01!')).toBe('grupovip01');

    const cache = new MemoryCacheStore();
    let calls = 0;
    const fetchMock: typeof fetch = async () => {
      calls++;
      return new Response(
        JSON.stringify({ data: { generateShortLink: { shortLink: 'https://shope.ee/shortABC' } } }),
        { status: 200 },
      );
    };

    const ctx = {
      workspaceId: 'ws1',
      config: {},
      credentials: { appId: 'app1', secret: 'sec1' },
      cache,
      fetchImpl: fetchMock,
      skipRateLimit: true,
    };

    const l1 = await shopeeAdapter.buildAffiliateLink(
      ctx,
      'https://shopee.com.br/product/1/2',
      { subId: 'grupo-vip_01' },
    );
    const l2 = await shopeeAdapter.buildAffiliateLink(
      ctx,
      'https://shopee.com.br/product/1/2',
      { subId: 'grupo-vip_01' },
    );

    expect(l1).toBe('https://shope.ee/shortABC');
    expect(l2).toBe('https://shope.ee/shortABC');
    expect(calls).toBe(1);
  });

  it('faz retry automático em error [10000]: System Error no shopeeGraphql', async () => {
    let calls = 0;
    const fetchMock: typeof fetch = async () => {
      calls++;
      if (calls < 2) {
        return new Response(
          JSON.stringify({ errors: [{ message: 'error [10000]: System Error' }] }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ data: { productOfferV2: { nodes: [{ itemId: '999' }] } } }),
        { status: 200 },
      );
    };

    const data = await shopeeGraphql<{ productOfferV2: { nodes: Array<{ itemId: string }> } }>(
      'app1',
      'sec1',
      'query { productOfferV2(keyword: "casa") { nodes { itemId } } }',
      { fetchImpl: fetchMock, retryBaseDelayMs: 1 },
    );

    expect(calls).toBe(2);
    expect(data.productOfferV2.nodes[0]?.itemId).toBe('999');
  });

  it('omite listType: 1 na busca, faz fallback em [10000] e mantém resultados parciais', async () => {
    const queries: string[] = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string };
      const q = body.query ?? '';
      queries.push(q);

      expect(q).not.toContain('listType: 1');

      if (q.includes('"air fryer"')) {
        if (!q.includes('listType: 0')) {
          return new Response(
            JSON.stringify({ errors: [{ message: 'error [10000]: System Error' }] }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              productOfferV2: {
                nodes: [
                  {
                    itemId: '101',
                    shopId: '55',
                    productName: 'Air Fryer 5L Casa',
                    priceMin: '249.90',
                    commissionRate: '0.10',
                  },
                ],
              },
            },
          }),
          { status: 200 },
        );
      }

      if (q.includes('"tapete"')) {
        return new Response(
          JSON.stringify({ errors: [{ message: 'error [10000]: System Error' }] }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ data: { productOfferV2: { nodes: [] } } }), {
        status: 200,
      });
    };

    const ctx = {
      workspaceId: 'ws1',
      config: {},
      credentials: { appId: 'app1', secret: 'sec1' },
      cache: new MemoryCacheStore(),
      fetchImpl: fetchMock,
      skipRateLimit: true,
    };

    const items = await shopeeAdapter.search!(ctx, {
      keywords: ['air fryer', 'tapete'],
    });

    expect(items).toHaveLength(1);
    expect(items[0]?.externalId).toBe('101');
    expect(items[0]?.title).toBe('Air Fryer 5L Casa');
    expect(queries.some((q) => q.includes('listType: 0'))).toBe(true);
  });
});

describe('KaBuM! / AWIN adapter', () => {
  it('mapeia catálogo KaBuM dando prioridade ao preço PIX e filtrando indisponíveis', () => {
    const fixture = JSON.parse(
      fs.readFileSync(path.join(fixturesDir, 'kabum-catalog.json'), 'utf8'),
    ) as { data: Array<Record<string, unknown>> };

    const p1 = mapKabumItem(fixture.data[0] as never)!;
    expect(p1.externalId).toBe('512345');
    expect(p1.price).toBe(379.9);
    expect(p1.originalPrice).toBe(529.9);
    expect(p1.platformDiscount).toBe(28);
    expect(p1.extra?.pix).toBe(true);

    expect(mapKabumItem(fixture.data[1] as never)).toBeNull();
  });

  it('gera link AWIN fallback cread.php corretamente', () => {
    const link = buildAwinFallbackLink(
      '3043887',
      'https://www.kabum.com.br/produto/512345/ssd-kingston-nv2-1tb',
      'grupo_tech',
    );
    const u = new URL(link);
    expect(u.origin + u.pathname).toBe('https://www.awin1.com/cread.php');
    expect(u.searchParams.get('awinmid')).toBe('17729');
    expect(u.searchParams.get('awinaffid')).toBe('3043887');
    expect(u.searchParams.get('clickref')).toBe('grupo_tech');
    expect(u.searchParams.get('ued')).toBe(
      'https://www.kabum.com.br/produto/512345/ssd-kingston-nv2-1tb',
    );
  });
});

describe('Mercado Livre adapter (anti-ban)', () => {
  it('extrai matt_word e matt_tool de um link meli.la expandido', async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === 'https://meli.la/2abcDEF') {
        return new Response(null, {
          status: 302,
          headers: {
            Location:
              'https://www.mercadolivre.com.br/p/MLB123456?matt_word=minhatag&matt_tool=987654',
          },
        });
      }
      return new Response('<html></html>', { status: 200 });
    };

    const params = await extractAffiliateParams('https://meli.la/2abcDEF', {
      cache: new MemoryCacheStore(),
      fetchImpl: fetchMock,
    });

    expect(params.mattWord).toBe('minhatag');
    expect(params.mattTool).toBe('987654');
  });

  it('monta link ML com URL canônica + matt_word e matt_tool', async () => {
    const link = await mercadoLivreAdapter.buildAffiliateLink(
      {
        workspaceId: 'ws1',
        config: { mattWord: 'minhatag', mattTool: '987654' },
        credentials: {},
      },
      'https://www.mercadolivre.com.br/notebook/p/MLB27491023?foo=bar#hash',
      { subId: 'ignored' },
    );
    expect(link).toBe(
      'https://www.mercadolivre.com.br/notebook/p/MLB27491023?matt_word=minhatag&matt_tool=987654',
    );
  });

  it('extrai produto de HTML via JSON-LD + original_price', () => {
    const html = fs.readFileSync(path.join(fixturesDir, 'ml-product.html'), 'utf8');
    const info = parseMlProductHtml(
      html,
      'MLB27491023',
      'https://www.mercadolivre.com.br/notebook/p/MLB27491023',
    )!;
    expect(info.title).toBe('Notebook Gamer RTX 4060 16GB 512GB');
    expect(info.price).toBe(5499);
    expect(info.originalPrice).toBe(6999);
    expect(info.platformDiscount).toBe(21);
  });

  it('para imediatamente e degrada para info parcial em 403/captcha (sem retry)', async () => {
    let calls = 0;
    const fetchMock: typeof fetch = async () => {
      calls++;
      return new Response('Access denied captcha', { status: 403 });
    };

    const info = await mercadoLivreAdapter.resolveProduct(
      {
        workspaceId: 'ws1',
        config: {},
        credentials: {},
        cache: new MemoryCacheStore(),
        fetchImpl: fetchMock,
        skipRateLimit: true,
      },
      'https://www.mercadolivre.com.br/ssd-kingston-1tb/p/MLB12345',
    );

    expect(calls).toBe(1);
    expect(info?.extra?.partial).toBe(true);
    expect(info?.extra?.blocked).toBe(true);
    expect(info?.title).toContain('ssd kingston 1tb');
  });

  it('para antes de /gz/account-verification ao expandir meli.la e preserva /up/MLBU + pdp_filters', async () => {
    const productHop =
      'https://www.mercadolivre.com.br/up/MLBU5083689442?matt_tool=38524122&pdp_filters=item_id%3AMLB5171847553&forceInApp=true';
    const loginHop = `https://www.mercadolivre.com.br/gz/account-verification?go=${encodeURIComponent(productHop)}`;

    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === 'https://meli.la/2SQ14fB') {
        return new Response(null, { status: 302, headers: { Location: productHop } });
      }
      if (url === productHop) {
        return new Response(null, { status: 302, headers: { Location: loginHop } });
      }
      return new Response('login', { status: 200 });
    };

    const match = await findAdapterForUrl('https://meli.la/2SQ14fB', {
      cache: new MemoryCacheStore(),
      fetchImpl: fetchMock,
    });

    expect(match?.adapter.id).toBe('mercadolivre');
    expect(match?.resolvedUrl).toBe(productHop);

    const parsed = match!.adapter.parseUrl(match!.resolvedUrl)!;
    expect(parsed.externalId).toBe('MLB5171847553');
    expect(parsed.canonicalUrl).toBe(
      'https://www.mercadolivre.com.br/up/MLBU5083689442?pdp_filters=item_id%3AMLB5171847553',
    );

    const affUrl = await match!.adapter.buildAffiliateLink(
      {
        workspaceId: 'ws1',
        config: { mattWord: 'guilherme_jorgeaa', mattTool: '54697822' },
        credentials: {},
      },
      parsed.canonicalUrl,
      {},
    );
    expect(affUrl).toBe(
      'https://www.mercadolivre.com.br/up/MLBU5083689442?pdp_filters=item_id%3AMLB5171847553&matt_word=guilherme_jorgeaa&matt_tool=54697822',
    );
  });

  it('rejeita /gz/account-verification sem ?go= válido e desenrola quando há ?go=', () => {
    expect(
      mercadoLivreAdapter.parseUrl(
        'https://www.mercadolivre.com.br/gz/account-verification?matt_word=x',
      ),
    ).toBeNull();

    const unwrapped = mercadoLivreAdapter.parseUrl(
      `https://www.mercadolivre.com.br/gz/account-verification?go=${encodeURIComponent(
        'https://www.mercadolivre.com.br/up/MLBU5083689442?pdp_filters=item_id%3AMLB5171847553',
      )}`,
    );
    expect(unwrapped).toEqual({
      externalId: 'MLB5171847553',
      canonicalUrl:
        'https://www.mercadolivre.com.br/up/MLBU5083689442?pdp_filters=item_id%3AMLB5171847553',
      extra: { upId: 'MLBU5083689442', itemId: 'MLB5171847553' },
    });
  });

  it('segue redirecionador HTML meta-refresh até meli.la e /social/, ignorando /gz/webdevice/config', async () => {
    const startUrl = 'https://go.querotambem.com.br/descontos/bfgcqa';
    const intermediateUrl = 'https://go.querotambem.com.br/_/go/fe4b2797?t=abc&m=noscript';
    const meliUrl = 'https://meli.la/2kzYWZm';
    const socialUrl =
      'https://www.mercadolivre.com.br/social/df20260406185019?matt_word=concorrente&matt_tool=9999&ref=XYZ';

    const socialHtml = `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;URL=//www.mercadolivre.com.br/gz/webdevice/config?go=${encodeURIComponent(socialUrl)}&amp;noscript=true"/></head><body>ok</body></html>`;

    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url === startUrl) {
        return new Response(
          `<html><head><noscript><meta http-equiv="refresh" content="0;url=/_/go/fe4b2797?t=abc&amp;m=noscript"></noscript></head></html>`,
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
        );
      }
      if (url === intermediateUrl) {
        return new Response(null, { status: 302, headers: { Location: meliUrl } });
      }
      if (url === meliUrl) {
        return new Response(null, { status: 301, headers: { Location: socialUrl } });
      }
      if (url === socialUrl) {
        return new Response(socialHtml, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const expanded = await expandUrl(startUrl, {
      cache: new MemoryCacheStore(),
      fetchImpl: fetchMock,
    });
    expect(expanded.finalUrl).toBe(socialUrl);
    expect(expanded.hops).toEqual([startUrl, intermediateUrl, meliUrl, socialUrl]);

    const match = await findAdapterForUrl(startUrl, {
      cache: new MemoryCacheStore(),
      fetchImpl: fetchMock,
    });
    expect(match?.adapter.id).toBe('mercadolivre');
    expect(match?.resolvedUrl).toBe(socialUrl);
  });

  it('extrai o produto em destaque de /social/ (__NORDIC_RENDERING_CTX__ card-featured) e gera link com afiliado próprio', async () => {
    const socialUrl =
      'https://www.mercadolivre.com.br/social/mm20250705041812?matt_word=concorrente&matt_tool=16367779&ref=ABC123';

    const nordicPayload = {
      title: 'MANDABRAZA | Perfil Social',
      app_data: {
        components: [
          {
            id: 'card-featured',
            type: 'recommendations',
            recommendation_data: {
              recommendation_info: {
                polycards: [
                  {
                    metadata: {
                      id: 'MLB5270953329',
                      product_id: 'MLB67714386',
                      url: 'www.mercadolivre.com.br/smartwatch-huawei-watch-fit-5/p/MLB67714386',
                      url_params: '?pdp_filters=item_id%3AMLB5270953329&matt_event_ts=123',
                      signal: { prc: 814.81, prc_disc_pct: 6, reviews_rating: 4.9, sales: 5000 },
                    },
                    pictures: { pictures: [{ id: '879649-MLA110592319201_042026' }] },
                    components: [
                      {
                        type: 'title',
                        id: 'title',
                        title: { text: 'Smartwatch HUAWEI WATCH FIT 5 AMOLED' },
                      },
                      {
                        type: 'price',
                        id: 'price',
                        price: {
                          previous_price: { value: 866.82 },
                          current_price: { value: 814.81 },
                          discount_pct: 6,
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    };

    const html = `<!DOCTYPE html><html><body><script id="__NORDIC_RENDERING_CTX__">_n.ctx.r=${JSON.stringify(nordicPayload)};</script></body></html>`;

    const directParsed = parseMlSocialHtml(html);
    expect(directParsed?.externalId).toBe('MLB67714386');
    expect(directParsed?.title).toBe('Smartwatch HUAWEI WATCH FIT 5 AMOLED');
    expect(directParsed?.price).toBe(814.81);
    expect(directParsed?.originalPrice).toBe(866.82);
    expect(directParsed?.imageUrl).toBe(
      'https://http2.mlstatic.com/D_NQ_NP_879649-MLA110592319201_042026-O.jpg',
    );
    expect(directParsed?.canonicalUrl).toBe(
      'https://www.mercadolivre.com.br/smartwatch-huawei-watch-fit-5/p/MLB67714386?pdp_filters=item_id%3AMLB5270953329',
    );

    const parsedRef = mercadoLivreAdapter.parseUrl(socialUrl);
    expect(parsedRef?.extra?.isSocialProfile).toBe('true');

    const resolved = await mercadoLivreAdapter.resolveProduct(
      {
        workspaceId: 'ws1',
        config: {},
        credentials: {},
        cache: new MemoryCacheStore(),
        fetchImpl: async () =>
          new Response(html, { status: 200, headers: { 'content-type': 'text/html' } }),
        skipRateLimit: true,
      },
      socialUrl,
    );
    expect(resolved?.canonicalUrl).toBe(
      'https://www.mercadolivre.com.br/smartwatch-huawei-watch-fit-5/p/MLB67714386?pdp_filters=item_id%3AMLB5270953329',
    );

    const ownAffiliate = await mercadoLivreAdapter.buildAffiliateLink(
      {
        workspaceId: 'ws1',
        config: { mattWord: 'guilherme_jorgeaa', mattTool: '54697822' },
        credentials: {},
      },
      resolved!.canonicalUrl,
      {},
    );
    expect(ownAffiliate).toBe(
      'https://www.mercadolivre.com.br/smartwatch-huawei-watch-fit-5/p/MLB67714386?pdp_filters=item_id%3AMLB5270953329&matt_word=guilherme_jorgeaa&matt_tool=54697822',
    );

    const noFeatured = await mercadoLivreAdapter.resolveProduct(
      {
        workspaceId: 'ws1',
        config: {},
        credentials: {},
        cache: new MemoryCacheStore(),
        fetchImpl: async () =>
          new Response('<html><body>captcha</body></html>', { status: 403 }),
        skipRateLimit: true,
      },
      socialUrl,
    );
    expect(noFeatured).toBeNull();
  });
});
