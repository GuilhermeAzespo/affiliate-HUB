import type { Platform } from '@ahub/shared';
import type { PrismaClient } from '@prisma/client';
import { logger } from '../lib/logger.js';
import { getAdapter } from '../platforms/registry.js';
import { queueEvents } from '../queues/events.js';
import { getPlatformAccountContext, ingestProduct } from './offers.js';
import { upsertProductAndSnapshot } from './products.js';

export interface WatchlistAlertCheckInput {
  baselinePrice: number;
  targetPrice?: number | null;
  dropPercent?: number | null;
  lastTriggeredAt?: Date | null;
}

const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function shouldTriggerWatchlistAlert(
  item: WatchlistAlertCheckInput,
  newPrice: number,
  now: Date,
): boolean {
  if (!Number.isFinite(newPrice) || newPrice <= 0) return false;

  if (item.lastTriggeredAt) {
    if (now.getTime() - item.lastTriggeredAt.getTime() < ALERT_COOLDOWN_MS) {
      return false;
    }
  }

  if (item.targetPrice != null && newPrice <= item.targetPrice) {
    return true;
  }

  if (item.dropPercent != null && item.dropPercent > 0 && item.baselinePrice > 0) {
    const dropPct = ((item.baselinePrice - newPrice) / item.baselinePrice) * 100;
    if (dropPct >= item.dropPercent) {
      return true;
    }
  }

  return false;
}

export async function checkDueWatchlistItems(db: PrismaClient): Promise<number> {
  const now = new Date();
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);

  const items = await db.watchlistItem.findMany({
    where: {
      active: true,
      product: {
        platform: { in: ['shopee', 'kabum', 'mercadolivre'] },
      },
      OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: twoHoursAgo } }],
    },
    include: { product: true },
    orderBy: { lastCheckedAt: 'asc' },
    take: 40,
  });

  let triggered = 0;
  const mlApiByWorkspace = new Map<string, boolean>();

  for (const item of items) {
    const platform = item.product.platform as Platform;
    const adapter = getAdapter(platform);
    if (!adapter) continue;

    try {
      const ctx = await getPlatformAccountContext(db, item.workspaceId, platform);

      if (platform === 'mercadolivre') {
        // ML só é monitorado pela API oficial — nunca por raspagem periódica.
        if (!mlApiByWorkspace.has(item.workspaceId)) {
          mlApiByWorkspace.set(item.workspaceId, Boolean(await ctx.getAccessToken?.()));
        }
        if (!mlApiByWorkspace.get(item.workspaceId)) continue;
        ctx.apiOnly = true;
      }

      const info = await adapter.resolveProduct(ctx, item.product.canonicalUrl);

      await db.watchlistItem.update({
        where: { id: item.id },
        data: { lastCheckedAt: now },
      });

      if (!info || info.price <= 0) continue;
      // Anúncio pausado/encerrado (informado pela API do ML): não vale disparar oferta.
      if (info.extra?.inactive) continue;

      await upsertProductAndSnapshot(db, info, 'watchlist');

      if (shouldTriggerWatchlistAlert(item, info.price, now)) {
        const res = await ingestProduct(db, item.workspaceId, info, 'search', {
          forceStatus: item.autoApprove ? 'approved' : 'pending',
          priority: 90,
        });

        await db.watchlistItem.update({
          where: { id: item.id },
          data: {
            lastTriggeredAt: now,
            baselinePrice: info.price,
          },
        });

        if (res.created) {
          queueEvents.emit('offer:new', {
            workspaceId: item.workspaceId,
            offerId: res.offer.id,
            platform: info.platform,
            title: info.title,
          });
        }
        triggered++;
      }
    } catch (err) {
      logger.warn({ err, watchlistId: item.id }, '[Watchlist] Erro ao verificar item');
    }
  }

  return triggered;
}
