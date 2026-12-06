import type {
  ChannelFilters,
  ChannelSchedule,
  OfferStatus,
  Platform,
  WorkspaceSettings,
} from '@ahub/shared';

export interface CandidateOffer {
  id: string;
  productId: string;
  platform: Platform;
  title: string;
  status: OfferStatus;
  priority: number;
  price: number;
  platformDiscount: number | null;
  realDiscount: number | null;
  dealScore: number;
  createdAt: Date;
}

export interface ChannelDispatchContext {
  channelId: string;
  schedule: ChannelSchedule;
  filters: ChannelFilters;
  dispatchedOfferIds: Set<string>;
  recentProductSentAt: Map<string, Date>;
  lastPlatformSent: Platform | null;
}

export interface PlannerSelectionInput {
  candidates: CandidateOffer[];
  channel: ChannelDispatchContext;
  settings: Pick<
    WorkspaceSettings,
    'autoApproveSearch' | 'minDealScoreAutoApprove' | 'resendAfterDays' | 'mlMaxPostsPerDay'
  > & {
    autoApproveAll?: boolean;
  };
  mlSentToday: number;
  now: Date;
}

export function isOfferEligibleForChannel(
  offer: CandidateOffer,
  input: PlannerSelectionInput,
): boolean {
  const { channel, settings, mlSentToday, now } = input;
  const { schedule, filters } = channel;

  // Nunca planeja ofertas sem preço válido
  if (!Number.isFinite(offer.price) || offer.price <= 0) {
    return false;
  }

  // Status permitido
  const isApproved = offer.status === 'approved';
  const isAutoApprovable =
    offer.status === 'pending' &&
    (settings.autoApproveAll === true ||
      (settings.autoApproveSearch && offer.dealScore >= settings.minDealScoreAutoApprove));

  if (!isApproved && !isAutoApprovable) {
    return false;
  }

  // Já despachada para este canal
  if (channel.dispatchedOfferIds.has(offer.id)) {
    return false;
  }

  // Cooldown do mesmo produto no canal
  const lastProductSent = channel.recentProductSentAt.get(offer.productId);
  if (lastProductSent) {
    const resendCutoffMs = settings.resendAfterDays * 24 * 60 * 60 * 1000;
    if (now.getTime() - lastProductSent.getTime() < resendCutoffMs) {
      return false;
    }
  }

  // Limite diário de Mercado Livre no workspace
  if (offer.platform === 'mercadolivre' && mlSentToday >= settings.mlMaxPostsPerDay) {
    return false;
  }

  // Filtros do canal (schedule)
  if (schedule.platforms.length > 0 && !schedule.platforms.includes(offer.platform)) {
    return false;
  }
  if (offer.dealScore < schedule.minDealScore) {
    return false;
  }
  const effectiveDiscount = offer.realDiscount ?? offer.platformDiscount ?? 0;
  if (effectiveDiscount < schedule.minDiscount) {
    return false;
  }

  // Filtros de preço e palavras-chave
  if (filters.minPrice != null && offer.price < filters.minPrice) {
    return false;
  }
  if (filters.maxPrice != null && offer.price > filters.maxPrice) {
    return false;
  }

  const lowerTitle = offer.title.toLowerCase();
  if (filters.includeKeywords.length > 0) {
    const matchesAny = filters.includeKeywords.some((kw) =>
      lowerTitle.includes(kw.trim().toLowerCase()),
    );
    if (!matchesAny) return false;
  }
  if (filters.excludeKeywords.length > 0) {
    const matchesExcluded = filters.excludeKeywords.some((kw) => {
      const clean = kw.trim().toLowerCase();
      return clean.length > 0 && lowerTitle.includes(clean);
    });
    if (matchesExcluded) return false;
  }

  return true;
}

export function selectNextOfferForChannel(input: PlannerSelectionInput): CandidateOffer | null {
  const eligible = input.candidates.filter((offer) => isOfferEligibleForChannel(offer, input));
  if (eligible.length === 0) return null;

  const lastPlatform = input.channel.lastPlatformSent;

  eligible.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;

    // Preferir plataforma diferente da última enviada no canal quando prioridades forem iguais
    // mas mantendo ofertas com score muito maior (> 15 pts de diferença) à frente
    const scoreDiff = b.dealScore - a.dealScore;
    if (Math.abs(scoreDiff) > 15) return scoreDiff;

    if (lastPlatform) {
      const aDiffers = a.platform !== lastPlatform ? 1 : 0;
      const bDiffers = b.platform !== lastPlatform ? 1 : 0;
      if (bDiffers !== aDiffers) return bDiffers - aDiffers;
    }

    if (scoreDiff !== 0) return scoreDiff;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  return eligible[0] ?? null;
}
