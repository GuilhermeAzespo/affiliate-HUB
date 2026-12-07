import { describe, expect, it } from 'vitest';
import {
  matchSubIdToChannel,
  parseAwinTransaction,
  parseShopeeConversionNode,
} from '../src/domain/commissions.js';
import { shouldTriggerWatchlistAlert } from '../src/domain/watchlist.js';

describe('commissions parser & channel attribution', () => {
  it('faz parse de conversionReport Shopee e transação AWIN', () => {
    const shopee = parseShopeeConversionNode({
      conversionId: 'conv_99',
      purchaseTime: 1700000000,
      conversionStatus: 'COMPLETED',
      totalCommission: '15.00',
      netCommission: '12.50',
      utmContent: 'grupotechvip-extra',
    });
    expect(shopee).toMatchObject({
      platform: 'shopee',
      externalId: 'conv_99',
      amount: 12.5,
      status: 'COMPLETED',
      subId: 'grupotechvip',
    });

    const awin = parseAwinTransaction({
      id: 887766,
      commissionAmount: { amount: 24.9, currency: 'BRL' },
      commissionStatus: 'approved',
      clickRefs: { clickRef: 'grupo-tech-vip' },
      transactionDate: '2026-05-10T14:20:00Z',
    });
    expect(awin).toMatchObject({
      platform: 'kabum',
      externalId: '887766',
      amount: 24.9,
      status: 'approved',
      subId: 'grupo-tech-vip',
    });
  });

  it('atribui subId Shopee (sem hífen) e AWIN (com hífen) ao mesmo canal', () => {
    const channels = [
      { id: 'ch_abc12345', name: 'Grupo Tech VIP!' },
      { id: 'ch_def67890', name: 'Casa & Cozinha' },
    ];

    expect(matchSubIdToChannel('grupotechvip', channels)).toBe('ch_abc12345');
    expect(matchSubIdToChannel('grupo-tech-vip', channels)).toBe('ch_abc12345');
    expect(matchSubIdToChannel('desconhecido', channels)).toBeNull();
  });
});

describe('watchlist drop alerts', () => {
  const now = new Date('2026-05-11T12:00:00Z');

  it('dispara por targetPrice ou dropPercent e respeita cooldown de 24h', () => {
    expect(
      shouldTriggerWatchlistAlert(
        { baselinePrice: 500, targetPrice: 400, dropPercent: 10 },
        399,
        now,
      ),
    ).toBe(true);

    expect(
      shouldTriggerWatchlistAlert(
        { baselinePrice: 500, targetPrice: null, dropPercent: 15 },
        420,
        now,
      ),
    ).toBe(true);

    // Queda insuficiente (5%)
    expect(
      shouldTriggerWatchlistAlert(
        { baselinePrice: 500, targetPrice: 350, dropPercent: 15 },
        475,
        now,
      ),
    ).toBe(false);

    // Dentro do cooldown de 24h
    expect(
      shouldTriggerWatchlistAlert(
        {
          baselinePrice: 500,
          targetPrice: 400,
          dropPercent: 10,
          lastTriggeredAt: new Date('2026-05-11T00:00:00Z'),
        },
        350,
        now,
      ),
    ).toBe(false);
  });
});
