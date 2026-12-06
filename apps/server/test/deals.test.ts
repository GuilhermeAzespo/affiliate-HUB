import { describe, expect, it } from 'vitest';
import { scoreDeal } from '../src/domain/deals.js';

describe('scoreDeal', () => {
  it('marca sem_historico quando count < 3', () => {
    const res = scoreDeal({
      price: 100,
      originalPrice: 150,
      platformDiscount: 33,
      history: { min: 100, median: 120, max: 140, count: 2 },
      rating: 4.8,
      sales: 500,
      commissionRate: 0.08,
    });
    expect(res.realDiscount).toBeNull();
    expect(res.flags).toContain('sem_historico');
    expect(res.score).toBeGreaterThan(0);
  });

  it('detecta menor_preco_30d e calcula realDiscount contra a mediana', () => {
    const res = scoreDeal({
      price: 70,
      originalPrice: 120,
      platformDiscount: 42,
      history: { min: 75, median: 100, max: 120, count: 10 },
      rating: 4.9,
      sales: 3000,
      commissionRate: 0.12,
    });

    expect(res.realDiscount).toBe(30);
    expect(res.flags).toContain('menor_preco_30d');
    expect(res.flags).toContain('alta_comissao');
    expect(res.flags).not.toContain('desconto_inflado');
    expect(res.score).toBeGreaterThanOrEqual(70);
  });

  it('penaliza desconto_inflado quando originalPrice > max * 1.15 ou desconto fake', () => {
    const honest = scoreDeal({
      price: 100,
      originalPrice: 120,
      platformDiscount: 17,
      history: { min: 95, median: 102, max: 120, count: 10 },
      rating: 4.5,
      sales: 200,
    });

    const inflatedByOriginal = scoreDeal({
      price: 100,
      originalPrice: 200,
      platformDiscount: 50,
      history: { min: 95, median: 102, max: 120, count: 10 },
      rating: 4.5,
      sales: 200,
    });

    expect(inflatedByOriginal.flags).toContain('desconto_inflado');
    expect(inflatedByOriginal.score).toBeLessThan(honest.score);
  });

  it('mantém monotonicidade: desconto real maior resulta em score >=', () => {
    const low = scoreDeal({
      price: 95,
      history: { min: 90, median: 100, max: 110, count: 8 },
      rating: 4.5,
      sales: 200,
    });
    const high = scoreDeal({
      price: 70,
      history: { min: 70, median: 100, max: 110, count: 8 },
      rating: 4.5,
      sales: 200,
    });
    expect(high.score).toBeGreaterThan(low.score);
  });
});
