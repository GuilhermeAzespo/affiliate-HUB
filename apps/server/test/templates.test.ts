import { DEFAULT_OFFER_TEMPLATE } from '@ahub/shared';
import { describe, expect, it } from 'vitest';
import { renderOfferTemplate } from '../src/domain/templates.js';

describe('renderOfferTemplate', () => {
  it('remove linhas cujo placeholder ficou vazio (cupom, badge, preco_original)', () => {
    const msg = renderOfferTemplate(
      {
        platform: 'shopee',
        title: 'Mouse Gamer Sem Fio',
        price: 149.9,
        originalPrice: null,
        discount: null,
        coupon: null,
        affiliateUrl: 'https://shope.ee/abc',
        dealFlags: [],
        hook: '🔥 OLHA ESSA OFERTA!',
      },
      {
        template: DEFAULT_OFFER_TEMPLATE,
        disclosure: { enabled: true, text: '#publi' },
      },
    );

    expect(msg).not.toContain('~De');
    expect(msg).not.toContain('Cupom');
    expect(msg).toContain('*Mouse Gamer Sem Fio*');
    expect(msg).toContain('Shopee');
    expect(msg).toContain('https://shope.ee/abc');
    expect(msg).toContain('#publi');
  });

  it('força disclosure #publi no Mercado Livre mesmo se desabilitado no workspace', () => {
    const msg = renderOfferTemplate(
      {
        platform: 'mercadolivre',
        title: 'Monitor 27 144Hz',
        price: 999,
        originalPrice: 1299,
        discount: 23,
        affiliateUrl: 'https://www.mercadolivre.com.br/p/MLB123?matt_word=a&matt_tool=1',
        hook: '⚡ PROMOÇÃO!',
      },
      {
        template: DEFAULT_OFFER_TEMPLATE,
        disclosure: { enabled: false, text: '' },
      },
    );

    expect(msg).toContain('#publi');
    expect(msg).toContain('(23% OFF)');
    expect(msg).toContain('~De');
  });

  it('exibe badge de menor preço e PIX quando presentes', () => {
    const msg = renderOfferTemplate(
      {
        platform: 'kabum',
        title: 'SSD NVMe 1TB',
        price: 379.9,
        affiliateUrl: 'https://tidd.ly/abc',
        dealFlags: ['menor_preco_30d'],
        isPix: true,
        coupon: 'KABUM10',
        hook: '🎯 OFERTA!',
      },
      {
        template: DEFAULT_OFFER_TEMPLATE,
        disclosure: { enabled: false, text: '#publi' },
      },
    );

    expect(msg).toContain('🔥 Menor preço dos últimos 30 dias · 💳 no PIX');
    expect(msg).toContain('🎟️ Cupom: *KABUM10*');
    expect(msg).not.toContain('#publi');
  });
});
