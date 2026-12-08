import { SourceFiltersSchema } from '@ahub/shared';
import { Queue, Worker, type Job } from 'bullmq';
import {
  extractPriceAndCouponFromText,
  extractUrlsWithSpans,
  matchesSourceFilters,
  rewriteMirroredText,
  type UrlSpan,
} from '../domain/mirror.js';
import { getPlatformAccountContext, ingestProduct, parseWorkspaceSettings } from '../domain/offers.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { findAdapterForUrl } from '../platforms/registry.js';
import type { PlatformAdapter } from '../platforms/types.js';
import { BULLMQ_PREFIX, getBullConnection } from './connection.js';
import { queueEvents } from './events.js';

export interface MirrorJobData {
  workspaceId: string;
  sourceId: string;
  messageId: string;
  text: string;
  previewTitle?: string | null;
}

let mirrorQueue: Queue<MirrorJobData> | null = null;
let mirrorWorker: Worker<MirrorJobData> | null = null;

export function getMirrorQueue(): Queue<MirrorJobData> {
  if (!mirrorQueue) {
    mirrorQueue = new Queue<MirrorJobData>('mirror', {
      connection: getBullConnection(),
      prefix: BULLMQ_PREFIX,
    });
  }
  return mirrorQueue;
}

export async function enqueueMirrorMessage(data: MirrorJobData): Promise<void> {
  const safeMsgId = data.messageId.replace(/[^A-Za-z0-9_-]/g, '_');
  await getMirrorQueue().add('mirror-msg', data, {
    jobId: `mirror-${data.sourceId}-${safeMsgId}`,
    removeOnComplete: 100,
    removeOnFail: 200,
  });
}

async function processMirrorJob(job: Job<MirrorJobData>): Promise<void> {
  const { workspaceId, sourceId, text } = job.data;
  const db = getDb();

  const source = await db.source.findUnique({
    where: { id: sourceId },
    include: { workspace: true },
  });
  if (!source || !source.active || source.workspaceId !== workspaceId) {
    return;
  }

  const filters = SourceFiltersSchema.parse(source.filters ?? {});
  const spans = extractUrlsWithSpans(text).slice(0, 5);
  if (spans.length === 0) return;

  const supported: Array<{ span: UrlSpan; adapter: PlatformAdapter; resolvedUrl: string }> = [];
  const unsupported: UrlSpan[] = [];

  for (const span of spans) {
    const found = await findAdapterForUrl(span.clean);
    if (found) {
      supported.push({ span, ...found });
    } else {
      unsupported.push(span);
    }
  }

  if (unsupported.length > 0 && filters.unsupportedLinks === 'drop_message') {
    logger.info(
      { sourceId, unsupported: unsupported.map((u) => u.clean) },
      '[Mirror] Mensagem descartada por política de links extras (drop_message)',
    );
    return;
  }
  if (supported.length === 0) {
    logger.debug(
      { sourceId, spansCount: spans.length, spans: spans.map((u) => u.clean) },
      '[Mirror] Nenhuma URL de loja suportada identificada na mensagem',
    );
    return;
  }

  const fallback = extractPriceAndCouponFromText(text);

  for (const item of supported.slice(0, 3)) {
    const { span, adapter, resolvedUrl } = item;

    if (filters.platforms.length > 0 && !filters.platforms.includes(adapter.id)) {
      continue;
    }

    const ctx = await getPlatformAccountContext(db, workspaceId, adapter.id);
    let info = await adapter.resolveProduct(ctx, resolvedUrl);
    if (!info) continue;

    const previewTitle = job.data.previewTitle?.trim();
    if (
      previewTitle &&
      (info.extra?.partial === true || info.title === 'Produto Mercado Livre' || info.title === 'gz')
    ) {
      info = { ...info, title: previewTitle };
    }

    if (info.price <= 0 && fallback.price) {
      info = { ...info, price: fallback.price };
    }

    if (!matchesSourceFilters({ text, productTitle: info.title, platform: adapter.id }, filters)) {
      continue;
    }

    let sourceText = text;
    if (source.rewriteMode === 'keep_text' && supported.length === 1) {
      const rewritten = rewriteMirroredText({
        text,
        productSpan: span,
        otherSpans: unsupported,
        unsupportedPolicy: filters.unsupportedLinks,
      });
      if (rewritten === null) continue;
      sourceText = rewritten;
    }

    const wsSettings = parseWorkspaceSettings(source.workspace.settings);
    const forceStatus =
      (source.autoApprove || wsSettings.autoApproveAll) && info.price > 0 ? 'approved' : 'pending';
    const res = await ingestProduct(db, workspaceId, info, 'mirror', {
      sourceId: source.id,
      sourceText,
      coupon: fallback.coupon,
      forceStatus,
    });

    logger.info(
      {
        workspaceId,
        sourceId: source.id,
        platform: info.platform,
        offerId: res.offer.id,
        created: res.created,
        title: info.title,
      },
      '[Mirror] Oferta processada',
    );

    if (res.created) {
      queueEvents.emit('offer:new', {
        workspaceId,
        offerId: res.offer.id,
        platform: info.platform,
        title: info.title,
      });
    }
  }
}

export async function startMirrorWorker(): Promise<void> {
  getMirrorQueue();

  if (!mirrorWorker) {
    mirrorWorker = new Worker<MirrorJobData>(
      'mirror',
      async (job) => {
        await processMirrorJob(job);
      },
      {
        connection: getBullConnection(),
        prefix: BULLMQ_PREFIX,
        concurrency: 2,
      },
    );

    mirrorWorker.on('failed', (job, err) => {
      logger.error({ err, jobId: job?.id }, '[Mirror] Job falhou');
    });
  }
}

export async function stopMirrorWorker(): Promise<void> {
  await mirrorWorker?.close();
  mirrorWorker = null;
  await mirrorQueue?.close();
  mirrorQueue = null;
}
