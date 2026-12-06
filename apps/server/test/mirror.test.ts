import { SourceFiltersSchema } from '@ahub/shared';
import { describe, expect, it } from 'vitest';
import {
  extractPriceAndCouponFromText,
  extractUrlsWithSpans,
  matchesSourceFilters,
  renderMirroredKeepText,
  rewriteMirroredText,
} from '../src/domain/mirror.js';

describe('mirror domain', () => {
  it('extrai URLs com spans exatos preservando texto ao redor', () => {
    const text = 'Oferta: https://www.kabum.com.br/produto/512345/ssd! Entre: https://chat.whatsapp.com/ABC123.';
    const spans = extractUrlsWithSpans(text);
    expect(spans).toHaveLength(2);
    expect(spans[0]?.clean).toBe('https://www.kabum.com.br/produto/512345/ssd');
    expect(text.slice(spans[0]!.start, spans[0]!.end)).toBe(spans[0]!.clean);
    expect(spans[1]?.clean).toBe('https://chat.whatsapp.com/ABC123');
    expect(text.slice(spans[1]!.start, spans[1]!.end)).toBe(spans[1]!.clean);
  });

  it('extrai menor preço e cupom de texto espelhado', () => {
    const text = 'De R$ 1.299,90 Por apenas R$ 899,50! Use o cupom: TECH15 hoje.';
    const res = extractPriceAndCouponFromText(text);
    expect(res.price).toBe(899.5);
    expect(res.coupon).toBe('TECH15');
  });

  it('aplica políticas drop_message e remove_link corretamente', () => {
    const text = [
      'SSD Kingston 1TB',
      '👉 https://www.kabum.com.br/produto/512345/ssd',
      'Entre no grupo:',
      'https://chat.whatsapp.com/XYZ999',
    ].join('\n');

    const spans = extractUrlsWithSpans(text);
    const productSpan = spans[0]!;
    const otherSpans = [spans[1]!];

    expect(
      rewriteMirroredText({
        text,
        productSpan,
        otherSpans,
        unsupportedPolicy: 'drop_message',
      }),
    ).toBeNull();

    const rewritten = rewriteMirroredText({
      text,
      productSpan,
      otherSpans,
      unsupportedPolicy: 'remove_link',
    });
    expect(rewritten).toBe('SSD Kingston 1TB\n👉 {link}');
  });

  it('força #publi ao renderizar keep_text para Mercado Livre', () => {
    const rendered = renderMirroredKeepText(
      'Notebook top!\n👉 {link}',
      'https://www.mercadolivre.com.br/p/MLB123?matt_word=x&matt_tool=1',
      'mercadolivre',
      { enabled: false, text: '' },
    );
    expect(rendered).toContain('https://www.mercadolivre.com.br/p/MLB123?matt_word=x&matt_tool=1');
    expect(rendered).toContain('#publi');
  });

  it('valida filtros de plataforma e palavras-chave', () => {
    const filters = SourceFiltersSchema.parse({
      platforms: ['shopee', 'kabum'],
      includeKeywords: ['ssd'],
      excludeKeywords: ['usado'],
    });

    expect(
      matchesSourceFilters({ text: 'SSD NVMe 1TB', platform: 'kabum' }, filters),
    ).toBe(true);
    expect(
      matchesSourceFilters({ text: 'SSD NVMe 1TB', platform: 'mercadolivre' }, filters),
    ).toBe(false);
    expect(
      matchesSourceFilters({ text: 'SSD usado barato', platform: 'kabum' }, filters),
    ).toBe(false);
  });
});
