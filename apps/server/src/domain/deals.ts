export interface PriceHistorySummary {
  min: number;
  median: number;
  max: number;
  count: number;
}

export interface ScoreDealInput {
  price: number;
  originalPrice?: number | null;
  platformDiscount?: number | null;
  history: PriceHistorySummary;
  rating?: number | null;
  sales?: number | null;
  commissionRate?: number | null;
}

export interface ScoreDealResult {
  score: number;
  realDiscount: number | null;
  flags: string[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function scoreDeal(input: ScoreDealInput): ScoreDealResult {
  const {
    price,
    originalPrice,
    platformDiscount,
    history,
    rating,
    sales,
    commissionRate,
  } = input;

  const flags: string[] = [];

  if (!Number.isFinite(price) || price <= 0) {
    return {
      score: 0,
      realDiscount: null,
      flags: ['sem_historico'],
    };
  }

  const hasHistory = history.count >= 3 && history.median > 0;
  const realDiscount = hasHistory
    ? Math.round((1 - price / history.median) * 100)
    : null;

  if (!hasHistory) {
    flags.push('sem_historico');
  } else {
    if (price <= history.min) {
      flags.push('menor_preco_30d');
    }
  }

  const inflatedByOriginal =
    hasHistory && originalPrice != null && history.max > 0 && originalPrice > history.max * 1.15;
  const inflatedByFakeDiscount =
    platformDiscount != null &&
    platformDiscount >= 30 &&
    realDiscount != null &&
    realDiscount < 5;

  const isInflated = inflatedByOriginal || inflatedByFakeDiscount;
  if (isInflated) {
    flags.push('desconto_inflado');
  }

  if (commissionRate != null && commissionRate >= 0.1) {
    flags.push('alta_comissao');
  }

  const effectiveDiscount =
    realDiscount != null
      ? realDiscount
      : platformDiscount != null
        ? platformDiscount * 0.7
        : 0;

  const descComponent = clamp(effectiveDiscount * 2, 0, 100);
  const ratingComponent =
    rating != null && Number.isFinite(rating) ? clamp(((rating - 3) / 2) * 100, 0, 100) : 50;
  const salesComponent = clamp((Math.log10(Math.max(0, sales ?? 0) + 1) / 4) * 100, 0, 100);
  const comComponent = clamp((commissionRate ?? 0) * 500, 0, 100);
  const lowestComponent = flags.includes('menor_preco_30d') ? 100 : 0;

  const rawScore = Math.round(
    0.45 * descComponent +
      0.2 * ratingComponent +
      0.15 * salesComponent +
      0.1 * comComponent +
      0.1 * lowestComponent,
  );

  const finalScore = clamp(rawScore - (isInflated ? 30 : 0), 0, 100);

  return {
    score: finalScore,
    realDiscount,
    flags,
  };
}
