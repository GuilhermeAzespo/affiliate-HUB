import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { parseOAuthRedirect } from '../src/domain/mlAuth.js';
import { MemoryCacheStore } from '../src/lib/cache.js';
import { mercadoLivreAdapter, pickMlApiTarget } from '../src/platforms/mercadolivre/adapter.js';
import {
  buildAuthorizationUrl,
  createPkcePair,
  exchangeAuthorizationCode,
  mapMlCatalogToProduct,
  mapMlItemToProduct,
  refreshAccessToken,
  tokenNeedsRefresh,
} from '../src/platforms/mercadolivre/api.js';
import type { PlatformAccountContext } from '../src/platforms/types.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('OAuth do Mercado Livre', () => {
  it('gera PKCE S256 válido e URL de autorização com state', () => {
    const { verifier, challenge } = createPkcePair();
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);

    const url = new URL(
      buildAuthorizationUrl(
        { clientId: '123', redirectUri: 'https://hub.exemplo.com/api/ml/oauth/callback' },
        'st4te',
        challenge,
      ),
    );
    expect(url.origin).toBe('https://auth.mercadolivre.com.br');
    expect(url.searchParams.get('client_id')).toBe('123');
    expect(url.searchParams.get('state')).toBe('st4te');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('https://hub.exemplo.com/api/ml/oauth/callback');
  });

  it('troca o code por tokens enviando PKCE e calcula expiração', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('grant_type')).toBe('authorization_code');
      expect(body.get('code_verifier')).toBe('verif');
      return jsonResponse({
        access_token: 'APP_USR-acc',
        refresh_token: 'TG-ref',
        expires_in: 21600,
        user_id: 999,
      });
    });

    const before = Date.now();
    const token = await exchangeAuthorizationCode(
      { clientId: 'c', clientSecret: 's', redirectUri: 'https://x/cb' },
      'CODE',
      'verif',
      fetchImpl as unknown as typeof fetch,
    );
    expect(token.accessToken).toBe('APP_USR-acc');
    expect(token.refreshToken).toBe('TG-ref');
    expect(token.userId).toBe('999');
    expect(token.expiresAt).toBeGreaterThanOrEqual(before + 21_600_000);
  });

  it('falha com mensagem clara quando não vem refresh_token (sem offline_access)', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ access_token: 'a', expires_in: 100 }));
    await expect(
      refreshAccessToken({ clientId: 'c', clientSecret: 's' }, 'old', fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow(/offline_access/);
  });

  it('propaga erro invalid_grant do refresh', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: 'invalid_grant', message: 'invalid_grant' }, 400),
    );
    await expect(
      refreshAccessToken({ clientId: 'c', clientSecret: 's' }, 'old', fetchImpl as unknown as typeof fetch),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_grant' });
  });

  it('renova com 10 min de antecedência', () => {
    const now = 1_000_000_000;
    expect(tokenNeedsRefresh({ expiresAt: now + 5 * 60_000 }, now)).toBe(true);
    expect(tokenNeedsRefresh({ expiresAt: now + 60 * 60_000 }, now)).toBe(false);
  });

  it('extrai code/state da URL de retorno colada manualmente', () => {
    expect(parseOAuthRedirect('https://hub.exemplo.com/api/ml/oauth/callback?code=TG-1&state=abc')).toEqual({
      code: 'TG-1',
      state: 'abc',
    });
    expect(parseOAuthRedirect('https://hub.exemplo.com/?code=TG-1')).toBeNull();
    expect(parseOAuthRedirect('não é url')).toBeNull();
  });
});

describe('mapeamento da API do ML', () => {
  it('usa sale_price (promoção) quando disponível', () => {
    const p = mapMlItemToProduct(
      {
        id: 'MLB123',
        title: 'Fone XYZ',
        price: 199.9,
        original_price: null,
        status: 'active',
        pictures: [{ secure_url: 'https://http2.mlstatic.com/D_1.jpg' }],
      },
      'https://produto.mercadolivre.com.br/MLB-123',
      { amount: 149.9, regular_amount: 199.9 },
    );
    expect(p.price).toBe(149.9);
    expect(p.originalPrice).toBe(199.9);
    expect(p.platformDiscount).toBe(25);
    expect(p.imageUrl).toBe('https://http2.mlstatic.com/D_1.jpg');
    expect(p.extra).toMatchObject({ source: 'ml_api' });
  });

  it('marca anúncio inativo e converte thumbnail http→https', () => {
    const p = mapMlItemToProduct(
      { id: 'MLB1', title: 'X', price: 10, status: 'paused', thumbnail: 'http://img/1.jpg' },
      'https://produto.mercadolivre.com.br/MLB-1',
    );
    expect(p.imageUrl).toBe('https://img/1.jpg');
    expect(p.extra).toMatchObject({ inactive: true, status: 'paused' });
  });

  it('usa o buy box do produto de catálogo', () => {
    const p = mapMlCatalogToProduct(
      {
        id: 'MLB555',
        name: 'Smartphone',
        pictures: [{ url: 'https://img/c.jpg' }],
        buy_box_winner: { item_id: 'MLB777', price: 900, original_price: 1200 },
      },
      'https://www.mercadolivre.com.br/smartphone/p/MLB555',
    );
    expect(p.price).toBe(900);
    expect(p.platformDiscount).toBe(25);
    expect(p.extra).toMatchObject({ buyBoxItemId: 'MLB777' });
  });

  it('escolhe o recurso certo da API para cada formato de URL', () => {
    const parse = (url: string) => mercadoLivreAdapter.parseUrl(url)!;
    expect(pickMlApiTarget(parse('https://produto.mercadolivre.com.br/MLB-123456-fone-_JM'))).toEqual({
      kind: 'item',
      id: 'MLB123456',
    });
    expect(pickMlApiTarget(parse('https://www.mercadolivre.com.br/fone/p/MLB999'))).toEqual({
      kind: 'catalog',
      id: 'MLB999',
    });
    expect(
      pickMlApiTarget(parse('https://www.mercadolivre.com.br/fone/p/MLB999?pdp_filters=item_id:MLB321')),
    ).toEqual({ kind: 'item', id: 'MLB321' });
    expect(pickMlApiTarget(parse('https://www.mercadolivre.com.br/up/MLBU111'))).toBeNull();
  });
});

describe('busca do ML pela API oficial', () => {
  function makeCtx(fetchImpl: typeof fetch, token: string | null = 'APP_USR-token'): PlatformAccountContext {
    return {
      workspaceId: 'ws1',
      config: {},
      credentials: {},
      cache: new MemoryCacheStore(),
      fetchImpl,
      skipRateLimit: true,
      getAccessToken: async () => token,
    };
  }

  const rule = { keywords: ['air fryer'], minDiscount: 10, minPrice: 100, maxPrice: 1000 };

  it('usa a busca de anúncios e aplica os filtros da regra', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      expect(url.startsWith('https://api.mercadolibre.com/sites/MLB/search?q=air%20fryer')).toBe(true);
      return jsonResponse({
        results: [
          {
            id: 'MLB111',
            title: 'Air Fryer A',
            price: 300,
            original_price: 400,
            permalink: 'https://produto.mercadolivre.com.br/MLB-111-air-fryer-a-_JM',
            thumbnail: 'http://http2.mlstatic.com/D_1-I.jpg',
          },
          { id: 'MLB222', title: 'Sem desconto', price: 300, original_price: null, permalink: '' },
          { id: 'MLB333', title: 'Cara demais', price: 5000, original_price: 9000 },
        ],
      });
    });

    const items = await mercadoLivreAdapter.search!(makeCtx(fetchImpl as unknown as typeof fetch), rule);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      externalId: 'MLB111',
      price: 300,
      platformDiscount: 25,
      canonicalUrl: 'https://produto.mercadolivre.com.br/MLB-111-air-fryer-a-_JM',
      imageUrl: 'https://http2.mlstatic.com/D_1-O.jpg',
    });
  });

  it('cai para a busca de catálogo quando a busca de anúncios dá 403', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/sites/MLB/search')) {
        return jsonResponse({ message: 'forbidden', error: 'PolicyAgent' }, 403);
      }
      if (url.includes('/products/search')) {
        return jsonResponse({ results: [{ id: 'MLB900' }, { id: 'MLB901' }] });
      }
      if (url.endsWith('/products/MLB900')) {
        return jsonResponse({
          id: 'MLB900',
          name: 'Air Fryer Catálogo',
          buy_box_winner: { item_id: 'MLB5', price: 350, original_price: 500 },
        });
      }
      if (url.endsWith('/products/MLB901')) {
        return jsonResponse({ id: 'MLB901', name: 'Sem buy box', buy_box_winner: null });
      }
      throw new Error(`URL inesperada: ${url}`);
    });

    const ctx = makeCtx(fetchImpl as unknown as typeof fetch);
    const items = await mercadoLivreAdapter.search!(ctx, rule);
    expect(items.map((i) => i.externalId)).toEqual(['MLB900']);
    expect(items[0]?.canonicalUrl).toBe('https://www.mercadolivre.com.br/p/MLB900');

    // Na execução seguinte já pula direto para o catálogo (403 fica em cache).
    calls.length = 0;
    await mercadoLivreAdapter.search!(ctx, rule);
    expect(calls.some((u) => u.includes('/sites/MLB/search'))).toBe(false);
    expect(calls.every((u) => u.startsWith('https://api.mercadolibre.com/'))).toBe(true);
  });

  it('sem API conectada não busca nada (nem no site)', async () => {
    const fetchImpl = vi.fn();
    await expect(
      mercadoLivreAdapter.search!(makeCtx(fetchImpl as unknown as typeof fetch, null), rule),
    ).rejects.toThrow(/API oficial/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('resolveProduct do ML com API oficial', () => {
  function makeCtx(fetchImpl: typeof fetch, extra: Partial<PlatformAccountContext> = {}): PlatformAccountContext {
    return {
      workspaceId: 'ws1',
      config: {},
      credentials: {},
      cache: new MemoryCacheStore(),
      fetchImpl,
      skipRateLimit: true,
      getAccessToken: async () => 'APP_USR-token',
      ...extra,
    };
  }

  it('resolve pela API sem tocar no site', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer APP_USR-token');
      if (url.includes('/items?ids=')) {
        return jsonResponse([
          { code: 200, body: { id: 'MLB123456', title: 'Fone API', price: 100, status: 'active' } },
        ]);
      }
      if (url.includes('/sale_price')) return jsonResponse({ amount: 80, regular_amount: 100 });
      throw new Error(`URL inesperada: ${url}`);
    });

    const info = await mercadoLivreAdapter.resolveProduct(
      makeCtx(fetchImpl as unknown as typeof fetch),
      'https://produto.mercadolivre.com.br/MLB-123456-fone-_JM',
    );

    expect(info?.title).toBe('Fone API');
    expect(info?.price).toBe(80);
    expect(info?.externalId).toBe('MLB123456');
    expect(calls.every((u) => u.startsWith('https://api.mercadolibre.com/'))).toBe(true);
  });

  it('em modo apiOnly não cai para raspagem quando a API falha', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith('https://api.mercadolibre.com/')) return jsonResponse({ message: 'boom' }, 500);
      throw new Error(`não deveria acessar o site: ${url}`);
    });

    const info = await mercadoLivreAdapter.resolveProduct(
      makeCtx(fetchImpl as unknown as typeof fetch, { apiOnly: true }),
      'https://produto.mercadolivre.com.br/MLB-123456-fone-_JM',
    );
    expect(info).toBeNull();
  });

  it('sem token conectado usa o modo antigo (plano B)', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      expect(url.startsWith('https://api.mercadolibre.com/')).toBe(false);
      return new Response('<html><head><meta property="og:title" content="Fone Site - Mercado Livre"></head></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    });

    const info = await mercadoLivreAdapter.resolveProduct(
      makeCtx(fetchImpl as unknown as typeof fetch, { getAccessToken: async () => null }),
      'https://produto.mercadolivre.com.br/MLB-123456-fone-_JM',
    );
    expect(info?.title).toBe('Fone Site');
  });
});
