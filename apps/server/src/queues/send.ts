import type { Platform } from '@ahub/shared';
import { DelayedError, Queue, Worker, type Job } from 'bullmq';
import { telegramBotManager } from '../channels/telegram/bot.js';
import { WaRateLimitError, waManager } from '../channels/whatsapp/manager.js';
import { getEnv } from '../config/env.js';
import { generateOfferAiCopy } from '../domain/ai.js';
import { renderMirroredKeepText } from '../domain/mirror.js';
import { getPlatformAccountContext, parseWorkspaceSettings } from '../domain/offers.js';
import { upsertProductAndSnapshot } from '../domain/products.js';
import { maybeWrapShortLink } from '../domain/shortener.js';
import { renderOfferTemplate } from '../domain/templates.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { getAdapter } from '../platforms/registry.js';
import { BULLMQ_PREFIX, getBullConnection } from './connection.js';
import { queueEvents } from './events.js';

export interface SendJobData {
  dispatchId: string;
}

let sendQueue: Queue<SendJobData> | null = null;
let sendWorker: Worker<SendJobData> | null = null;
const lastWorkspaceSendAt = new Map<string, number>();

export function slugifyChannelName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

export function getSendQueue(): Queue<SendJobData> {
  if (!sendQueue) {
    sendQueue = new Queue<SendJobData>('send', {
      connection: getBullConnection(),
      prefix: BULLMQ_PREFIX,
    });
  }
  return sendQueue;
}

export async function enqueueSendDispatch(dispatchId: string, delayMs = 0): Promise<void> {
  await getSendQueue().add(
    'dispatch',
    { dispatchId },
    {
      jobId: `dispatch-${dispatchId}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 60_000 },
      delay: delayMs,
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  );
}

async function waitAntiBanSpacing(workspaceId: string): Promise<void> {
  const prev = lastWorkspaceSendAt.get(workspaceId) ?? 0;
  const minSpacingMs = 6000 + Math.floor(Math.random() * 14_001); // 6s a 20s
  const elapsed = Date.now() - prev;
  if (prev > 0 && elapsed < minSpacingMs) {
    await new Promise((resolve) => setTimeout(resolve, minSpacingMs - elapsed));
  }
}

async function processSendJob(job: Job<SendJobData>, token?: string): Promise<void> {
  const db = getDb();
  const dispatch = await db.dispatch.findUnique({
    where: { id: job.data.dispatchId },
    include: {
      channel: { include: { workspace: true } },
      offer: { include: { product: true, source: true } },
    },
  });

  if (!dispatch || dispatch.status !== 'queued') return;

  const { channel, offer } = dispatch;
  const workspace = channel.workspace;
  const product = offer.product;
  const platform = product.platform as Platform;
  const settings = parseWorkspaceSettings(workspace.settings);
  const adapter = getAdapter(platform);

  if (!adapter) {
    await db.dispatch.update({
      where: { id: dispatch.id },
      data: { status: 'failed', error: `Adapter ausente para ${platform}` },
    });
    return;
  }

  const ctx = await getPlatformAccountContext(db, workspace.id, platform);

  // Revalidação de preço apenas para Shopee e KaBuM! se oferta > 6h (nunca Mercado Livre)
  let currentPrice = offer.price;
  let currentOriginalPrice = offer.originalPrice;
  let currentDiscount = offer.realDiscount ?? offer.platformDiscount;
  let isPix = false;

  const sixHoursMs = 6 * 60 * 60 * 1000;
  if (
    (platform === 'shopee' || platform === 'kabum') &&
    Date.now() - offer.updatedAt.getTime() > sixHoursMs
  ) {
    try {
      const fresh = await adapter.resolveProduct(ctx, offer.baseUrl);
      if (fresh && fresh.price > 0) {
        currentPrice = fresh.price;
        currentOriginalPrice = fresh.originalPrice ?? currentOriginalPrice;
        currentDiscount = fresh.platformDiscount ?? currentDiscount;
        isPix = fresh.extra?.pix === true;
        await upsertProductAndSnapshot(db, fresh, 'revalidate');
        await db.offer.update({
          where: { id: offer.id },
          data: {
            price: currentPrice,
            originalPrice: currentOriginalPrice,
            platformDiscount: fresh.platformDiscount ?? offer.platformDiscount,
          },
        });
      }
    } catch (err) {
      logger.warn({ err, offerId: offer.id }, '[Send] Falha na revalidação de preço, seguindo com preço atual');
    }
  }

  const subId = slugifyChannelName(channel.name) || channel.id.slice(-8);
  const rawAffiliateUrl = await adapter.buildAffiliateLink(ctx, offer.baseUrl, { subId });

  const publicUrl = (() => {
    try {
      return getEnv().PUBLIC_URL;
    } catch {
      return process.env.PUBLIC_URL;
    }
  })();

  const affiliateUrl = await maybeWrapShortLink(db, {
    platform,
    targetUrl: rawAffiliateUrl,
    offerId: offer.id,
    channelId: channel.id,
    useShortener: settings.useShortener,
    publicUrl,
  });

  let text: string;
  if (
    offer.origin === 'mirror' &&
    offer.source?.rewriteMode === 'keep_text' &&
    offer.sourceText?.includes('{link}')
  ) {
    text = renderMirroredKeepText(
      offer.sourceText,
      affiliateUrl,
      platform,
      settings.disclosure,
    );
  } else {
    let aiHook: string | undefined;
    let aiCopy = offer.copy;

    if ((settings.ai.enabled || offer.source?.rewriteMode === 'ai') && !aiCopy) {
      const generated = await generateOfferAiCopy({
        title: product.title,
        category: product.category,
        platform,
        tone: settings.ai.tone,
      });
      if (generated) {
        aiHook = generated.hook;
        aiCopy = generated.copy;
        await db.offer
          .update({
            where: { id: offer.id },
            data: { copy: aiCopy },
          })
          .catch(() => {});
      }
    }

    text = renderOfferTemplate(
      {
        platform,
        title: product.title,
        price: currentPrice,
        originalPrice: currentOriginalPrice,
        discount: currentDiscount,
        coupon: offer.coupon,
        affiliateUrl,
        dealFlags: offer.dealFlags,
        isPix,
        aiCopy,
        hook: aiHook,
      },
      settings,
    );
  }

  if (channel.type === 'whatsapp_group') {
    await waitAntiBanSpacing(workspace.id);
  }

  try {
    let messageId: string | null = null;
    if (channel.type === 'whatsapp_group') {
      messageId = await waManager.send(workspace.id, channel.externalId, {
        text,
        imageUrl: product.imageUrl,
      });
      lastWorkspaceSendAt.set(workspace.id, Date.now());
    } else if (channel.type === 'telegram_chat') {
      messageId = await telegramBotManager.send(channel.externalId, {
        text,
        imageUrl: product.imageUrl,
      });
    } else {
      await db.dispatch.update({
        where: { id: dispatch.id },
        data: { status: 'skipped', error: `Tipo de canal não suportado: ${channel.type}` },
      });
      return;
    }

    await db.dispatch.update({
      where: { id: dispatch.id },
      data: {
        status: 'sent',
        sentAt: new Date(),
        affiliateUrl,
        messageId,
        error: null,
      },
    });

    if (offer.status !== 'sent') {
      await db.offer.update({
        where: { id: offer.id },
        data: { status: 'sent' },
      });
    }

    queueEvents.emit('dispatch:sent', {
      workspaceId: workspace.id,
      channelId: channel.id,
      offerId: offer.id,
      dispatchId: dispatch.id,
    });
  } catch (err) {
    if (err instanceof WaRateLimitError) {
      await job.moveToDelayed(Date.now() + err.retryAfterMs, token);
      throw new DelayedError();
    }
    throw err;
  }
}

export async function startSendWorker(): Promise<void> {
  getSendQueue();

  if (!sendWorker) {
    sendWorker = new Worker<SendJobData>(
      'send',
      async (job, token) => {
        await processSendJob(job, token);
      },
      {
        connection: getBullConnection(),
        prefix: BULLMQ_PREFIX,
        concurrency: 1,
      },
    );

    sendWorker.on('failed', async (job, err) => {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ err, jobId: job?.id, attempts: job?.attemptsMade }, '[Send] Job falhou');
      if (job?.data.dispatchId && job.attemptsMade >= (job.opts.attempts ?? 3)) {
        await getDb()
          .dispatch.update({
            where: { id: job.data.dispatchId },
            data: { status: 'failed', error: msg },
          })
          .catch(() => {});
        queueEvents.emit('job:error', {
          queue: 'send',
          id: job.data.dispatchId,
          message: msg,
        });
      }
    });
  }
}

export async function stopSendWorker(): Promise<void> {
  await sendWorker?.close();
  sendWorker = null;
  await sendQueue?.close();
  sendQueue = null;
}
