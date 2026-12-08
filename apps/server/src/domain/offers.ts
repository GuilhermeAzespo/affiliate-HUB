import {
  WorkspaceSettingsSchema,
  type OfferOrigin,
  type OfferStatus,
  type Platform,
  type WorkspaceSettings,
} from '@ahub/shared';
import type { Offer, PrismaClient, Product } from '@prisma/client';
import { decryptJson } from '../lib/crypto.js';
import type { PlatformAccountContext, ProductInfo } from '../platforms/types.js';
import { scoreDeal } from './deals.js';
import { getMlAccessToken } from './mlAuth.js';
import { getProductHistory, upsertProductAndSnapshot } from './products.js';

export function parseWorkspaceSettings(raw: unknown): WorkspaceSettings {
  return WorkspaceSettingsSchema.parse(raw ?? {});
}

export async function getPlatformAccountContext(
  db: PrismaClient,
  workspaceId: string,
  platform: Platform,
): Promise<PlatformAccountContext> {
  const account = await db.platformAccount.findUnique({
    where: { workspaceId_platform: { workspaceId, platform } },
  });

  if (!account) {
    return {
      workspaceId,
      config: {},
      credentials: {},
    };
  }

  let credentials: Record<string, unknown> = {};
  if (account.credentialsEnc) {
    try {
      credentials = decryptJson(account.credentialsEnc);
    } catch {
      credentials = {};
    }
  }

  return {
    workspaceId,
    config: (account.config as Record<string, unknown>) ?? {},
    credentials,
    ...(platform === 'mercadolivre'
      ? { getAccessToken: () => getMlAccessToken(db, workspaceId) }
      : {}),
  };
}

export interface IngestProductOptions {
  coupon?: string | null;
  sourceId?: string | null;
  sourceText?: string | null;
  searchRuleId?: string | null;
  forceStatus?: OfferStatus;
  priority?: number;
}

export interface IngestProductResult {
  product: Product;
  offer: Offer;
  created: boolean;
}

export async function ingestProduct(
  db: PrismaClient,
  workspaceId: string,
  info: ProductInfo,
  origin: OfferOrigin,
  opts: IngestProductOptions = {},
): Promise<IngestProductResult> {
  const workspace = await db.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
  });
  const settings = parseWorkspaceSettings(workspace.settings);

  const product = await upsertProductAndSnapshot(db, info, origin);
  const history = await getProductHistory(db, product.id, 30);

  const deal = scoreDeal({
    price: info.price,
    originalPrice: info.originalPrice,
    platformDiscount: info.platformDiscount,
    history,
    rating: info.rating,
    sales: info.sales,
    commissionRate: info.commissionRate,
  });

  const dedupeSince = new Date(Date.now() - settings.dedupeHours * 60 * 60 * 1000);
  const existingOffer = await db.offer.findFirst({
    where: {
      workspaceId,
      productId: product.id,
      status: { in: ['pending', 'approved'] },
      createdAt: { gte: dedupeSince },
    },
    orderBy: { createdAt: 'desc' },
  });

  let targetStatus: OfferStatus = 'pending';
  if (opts.forceStatus) {
    targetStatus = opts.forceStatus;
  } else if (settings.autoApproveAll && info.price > 0) {
    targetStatus = 'approved';
  } else if (origin === 'search') {
    targetStatus =
      settings.autoApproveSearch && info.price > 0 && deal.score >= settings.minDealScoreAutoApprove
        ? 'approved'
        : 'pending';
  } else if (origin === 'converter') {
    targetStatus = 'pending';
  }

  if (existingOffer) {
    const updated = await db.offer.update({
      where: { id: existingOffer.id },
      data: {
        price: info.price > 0 ? info.price : existingOffer.price,
        originalPrice: info.originalPrice ?? existingOffer.originalPrice,
        platformDiscount: info.platformDiscount ?? existingOffer.platformDiscount,
        realDiscount: deal.realDiscount,
        dealScore: deal.score,
        dealFlags: deal.flags,
        baseUrl: info.canonicalUrl,
        coupon: opts.coupon ?? existingOffer.coupon,
        searchRuleId: opts.searchRuleId ?? existingOffer.searchRuleId,
        priority: opts.priority != null ? Math.max(existingOffer.priority, opts.priority) : existingOffer.priority,
        status:
          opts.forceStatus === 'approved' || targetStatus === 'approved'
            ? 'approved'
            : existingOffer.status,
      },
    });
    return { product, offer: updated, created: false };
  }

  const createdOffer = await db.offer.create({
    data: {
      workspaceId,
      productId: product.id,
      origin,
      status: targetStatus,
      priority: opts.priority ?? 0,
      price: info.price,
      originalPrice: info.originalPrice ?? null,
      platformDiscount: info.platformDiscount ?? null,
      realDiscount: deal.realDiscount,
      dealScore: deal.score,
      dealFlags: deal.flags,
      baseUrl: info.canonicalUrl,
      coupon: opts.coupon ?? null,
      sourceId: opts.sourceId ?? null,
      sourceText: opts.sourceText ?? null,
      searchRuleId: opts.searchRuleId ?? null,
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    },
  });

  return { product, offer: createdOffer, created: true };
}

export async function expireOldOffers(db: PrismaClient): Promise<number> {
  const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const res = await db.offer.updateMany({
    where: {
      status: 'pending',
      createdAt: { lt: cutoff },
    },
    data: { status: 'expired' },
  });
  return res.count;
}
