import {
  ChannelFiltersSchema,
  ChannelScheduleSchema,
  type OfferStatus,
  type Platform,
} from '@ahub/shared';
import { Queue, Worker } from 'bullmq';
import { parseWorkspaceSettings } from '../domain/offers.js';
import { selectNextOfferForChannel, type CandidateOffer } from '../domain/planner.js';
import {
  computeDeterministicJitter,
  getDayStartInTimezone,
  inQuietHours,
  isWindowOpen,
  nextSlotDue,
} from '../domain/schedule.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { BULLMQ_PREFIX, getBullConnection } from './connection.js';
import { enqueueSendDispatch } from './send.js';

let plannerQueue: Queue | null = null;
let plannerWorker: Worker | null = null;

export function getPlannerQueue(): Queue {
  if (!plannerQueue) {
    plannerQueue = new Queue('planner', {
      connection: getBullConnection(),
      prefix: BULLMQ_PREFIX,
    });
  }
  return plannerQueue;
}

export async function runPlannerTick(): Promise<void> {
  const db = getDb();
  const now = new Date();

  const channels = await db.channel.findMany({
    where: {
      active: true,
      type: 'whatsapp_group', // telegram_chat será adicionado na Fase 3
    },
    include: {
      workspace: true,
    },
  });

  // Agrupa por workspace para reaproveitar settings e contagem de ML
  const mlTodayByWorkspace = new Map<string, number>();

  for (const channel of channels) {
    try {
      const settings = parseWorkspaceSettings(channel.workspace.settings);
      if (settings.paused) continue;
      if (inQuietHours(settings.quietHours, now, settings.timezone)) continue;

      const schedule = ChannelScheduleSchema.parse(channel.schedule ?? {});
      const filters = ChannelFiltersSchema.parse(channel.filters ?? {});

      if (!isWindowOpen(schedule, now, settings.timezone)) continue;

      const dayStart = getDayStartInTimezone(now, settings.timezone);

      const [lastSentDispatch, sentTodayCount] = await Promise.all([
        db.dispatch.findFirst({
          where: { channelId: channel.id, status: 'sent' },
          orderBy: { sentAt: 'desc' },
          include: { offer: { include: { product: { select: { platform: true } } } } },
        }),
        db.dispatch.count({
          where: {
            channelId: channel.id,
            status: 'sent',
            sentAt: { gte: dayStart },
          },
        }),
      ]);

      if (sentTodayCount >= schedule.maxPerDay) continue;

      // Evita duplicar se já existe um dispatch queued recente neste canal
      const queuedCount = await db.dispatch.count({
        where: { channelId: channel.id, status: 'queued' },
      });
      if (queuedCount > 0) continue;

      const jitter = computeDeterministicJitter(
        `${channel.id}:${lastSentDispatch?.sentAt?.toISOString() ?? 'init'}`,
        schedule.jitterMinutes,
      );
      if (!nextSlotDue(lastSentDispatch?.sentAt ?? null, schedule, now, jitter)) {
        continue;
      }

      if (!mlTodayByWorkspace.has(channel.workspaceId)) {
        const mlCount = await db.dispatch.count({
          where: {
            status: 'sent',
            sentAt: { gte: dayStart },
            offer: {
              workspaceId: channel.workspaceId,
              product: { platform: 'mercadolivre' },
            },
          },
        });
        mlTodayByWorkspace.set(channel.workspaceId, mlCount);
      }

      const mlSentToday = mlTodayByWorkspace.get(channel.workspaceId) ?? 0;

      const resendCutoff = new Date(
        now.getTime() - settings.resendAfterDays * 24 * 60 * 60 * 1000,
      );

      const [rawOffers, channelDispatches, recentProductDispatches] = await Promise.all([
        db.offer.findMany({
          where: {
            workspaceId: channel.workspaceId,
            status: settings.autoApproveSearch ? { in: ['approved', 'pending'] } : 'approved',
          },
          include: { product: true },
          orderBy: [{ priority: 'desc' }, { dealScore: 'desc' }, { createdAt: 'desc' }],
          take: 100,
        }),
        db.dispatch.findMany({
          where: { channelId: channel.id },
          select: { offerId: true },
        }),
        db.dispatch.findMany({
          where: {
            channelId: channel.id,
            status: 'sent',
            sentAt: { gte: resendCutoff },
          },
          select: {
            sentAt: true,
            offer: { select: { productId: true } },
          },
        }),
      ]);

      const candidates: CandidateOffer[] = rawOffers.map((o) => ({
        id: o.id,
        productId: o.productId,
        platform: o.product.platform as Platform,
        title: o.product.title,
        status: o.status as OfferStatus,
        priority: o.priority,
        price: o.price,
        platformDiscount: o.platformDiscount,
        realDiscount: o.realDiscount,
        dealScore: o.dealScore,
        createdAt: o.createdAt,
      }));

      const dispatchedOfferIds = new Set(channelDispatches.map((d) => d.offerId));
      const recentProductSentAt = new Map<string, Date>();
      for (const rd of recentProductDispatches) {
        if (!rd.sentAt) continue;
        const prev = recentProductSentAt.get(rd.offer.productId);
        if (!prev || rd.sentAt > prev) {
          recentProductSentAt.set(rd.offer.productId, rd.sentAt);
        }
      }

      const lastPlatformSent =
        (lastSentDispatch?.offer.product.platform as Platform | undefined) ?? null;

      const chosen = selectNextOfferForChannel({
        candidates,
        channel: {
          channelId: channel.id,
          schedule,
          filters,
          dispatchedOfferIds,
          recentProductSentAt,
          lastPlatformSent,
        },
        settings,
        mlSentToday,
        now,
      });

      if (!chosen) continue;

      const dispatch = await db.dispatch.create({
        data: {
          offerId: chosen.id,
          channelId: channel.id,
          status: 'queued',
          scheduledFor: now,
        },
      });

      await enqueueSendDispatch(dispatch.id);

      if (chosen.platform === 'mercadolivre') {
        mlTodayByWorkspace.set(channel.workspaceId, mlSentToday + 1);
      }

      logger.info(
        {
          channelId: channel.id,
          channelName: channel.name,
          offerId: chosen.id,
          platform: chosen.platform,
        },
        '[Planner] Oferta agendada para envio',
      );
    } catch (err) {
      logger.error({ err, channelId: channel.id }, '[Planner] Erro ao avaliar canal');
    }
  }
}

export async function startPlannerWorker(): Promise<void> {
  const queue = getPlannerQueue();

  await queue.upsertJobScheduler(
    'planner-tick',
    { every: 60_000 },
    { name: 'tick', data: {} },
  );

  if (!plannerWorker) {
    plannerWorker = new Worker(
      'planner',
      async () => {
        await runPlannerTick();
      },
      {
        connection: getBullConnection(),
        prefix: BULLMQ_PREFIX,
        concurrency: 1,
      },
    );

    plannerWorker.on('failed', (job, err) => {
      logger.error({ err, jobId: job?.id }, '[Planner] Job falhou');
    });
  }
}

export async function stopPlannerWorker(): Promise<void> {
  await plannerWorker?.close();
  plannerWorker = null;
  await plannerQueue?.close();
  plannerQueue = null;
}
