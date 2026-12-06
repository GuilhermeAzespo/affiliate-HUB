import { ChannelFiltersSchema, ChannelScheduleSchema } from '@ahub/shared';
import { describe, expect, it } from 'vitest';
import {
  isOfferEligibleForChannel,
  selectNextOfferForChannel,
  type CandidateOffer,
} from '../src/domain/planner.js';

const baseSettings = {
  autoApproveSearch: true,
  minDealScoreAutoApprove: 60,
  resendAfterDays: 7,
  mlMaxPostsPerDay: 40,
};

function makeOffer(overrides: Partial<CandidateOffer> = {}): CandidateOffer {
  return {
    id: 'o1',
    productId: 'p1',
    platform: 'shopee',
    title: 'SSD Kingston 1TB',
    status: 'approved',
    priority: 0,
    price: 350,
    platformDiscount: 20,
    realDiscount: 15,
    dealScore: 70,
    createdAt: new Date('2026-05-11T10:00:00Z'),
    ...overrides,
  };
}

describe('selectNextOfferForChannel', () => {
  const now = new Date('2026-05-11T12:00:00Z');

  it('prioriza priority > dealScore e alterna plataforma quando scores são próximos', () => {
    const candidates = [
      makeOffer({ id: 's1', productId: 'p1', platform: 'shopee', dealScore: 75 }),
      makeOffer({ id: 'k1', productId: 'p2', platform: 'kabum', dealScore: 72 }),
      makeOffer({ id: 'm1', productId: 'p3', platform: 'mercadolivre', priority: 100, dealScore: 50 }),
    ];

    const picked = selectNextOfferForChannel({
      candidates,
      channel: {
        channelId: 'c1',
        schedule: ChannelScheduleSchema.parse({}),
        filters: ChannelFiltersSchema.parse({}),
        dispatchedOfferIds: new Set(),
        recentProductSentAt: new Map(),
        lastPlatformSent: 'shopee',
      },
      settings: baseSettings,
      mlSentToday: 0,
      now,
    });

    expect(picked?.id).toBe('m1');

    // Sem o priority=100, prefere kabum (72) sobre shopee (75) porque lastPlatformSent='shopee'
    const pickedDiversity = selectNextOfferForChannel({
      candidates: candidates.slice(0, 2),
      channel: {
        channelId: 'c1',
        schedule: ChannelScheduleSchema.parse({}),
        filters: ChannelFiltersSchema.parse({}),
        dispatchedOfferIds: new Set(),
        recentProductSentAt: new Map(),
        lastPlatformSent: 'shopee',
      },
      settings: baseSettings,
      mlSentToday: 0,
      now,
    });

    expect(pickedDiversity?.id).toBe('k1');
  });

  it('respeita cap diário de ML, cooldown do produto e filtros de keyword', () => {
    const candidates = [
      makeOffer({ id: 'ml1', productId: 'pm', platform: 'mercadolivre', dealScore: 95 }),
      makeOffer({ id: 'k_old', productId: 'pk_old', platform: 'kabum', dealScore: 90 }),
      makeOffer({ id: 'k_bad', productId: 'pk_bad', platform: 'kabum', title: 'Cadeira Usada', dealScore: 90 }),
      makeOffer({ id: 'k_ok', productId: 'pk_ok', platform: 'kabum', title: 'Monitor LG UltraGear', dealScore: 75 }),
    ];

    const picked = selectNextOfferForChannel({
      candidates,
      channel: {
        channelId: 'c1',
        schedule: ChannelScheduleSchema.parse({}),
        filters: ChannelFiltersSchema.parse({ excludeKeywords: ['usada'] }),
        dispatchedOfferIds: new Set(),
        recentProductSentAt: new Map([
          ['pk_old', new Date('2026-05-10T12:00:00Z')],
        ]),
        lastPlatformSent: null,
      },
      settings: baseSettings,
      mlSentToday: 40, // atingiu cap de 40
      now,
    });

    expect(picked?.id).toBe('k_ok');
  });

  it('descarta ofertas com price <= 0 (ex.: ML parcial sem preço)', () => {
    const candidates = [
      makeOffer({ id: 'ml_zero', productId: 'pm0', platform: 'mercadolivre', price: 0, priority: 100 }),
      makeOffer({ id: 's_ok', productId: 'ps1', platform: 'shopee', price: 99.9, priority: 0 }),
    ];

    const picked = selectNextOfferForChannel({
      candidates,
      channel: {
        channelId: 'c1',
        schedule: ChannelScheduleSchema.parse({}),
        filters: ChannelFiltersSchema.parse({}),
        dispatchedOfferIds: new Set(),
        recentProductSentAt: new Map(),
        lastPlatformSent: null,
      },
      settings: baseSettings,
      mlSentToday: 0,
      now,
    });

    expect(picked?.id).toBe('s_ok');
  });

  it('aprova ofertas pendentes com score baixo quando autoApproveAll está ativo', () => {
    const lowScorePending = makeOffer({
      id: 'p_low',
      status: 'pending',
      dealScore: 10,
      price: 59.9,
    });

    const eligible = isOfferEligibleForChannel(lowScorePending, {
      candidates: [lowScorePending],
      channel: {
        channelId: 'c1',
        schedule: ChannelScheduleSchema.parse({}),
        filters: ChannelFiltersSchema.parse({}),
        dispatchedOfferIds: new Set(),
        recentProductSentAt: new Map(),
        lastPlatformSent: null,
      },
      settings: {
        ...baseSettings,
        autoApproveSearch: false,
        autoApproveAll: true,
        minDealScoreAutoApprove: 80,
      },
      mlSentToday: 0,
      now,
    });

    expect(eligible).toBe(true);
  });
});
