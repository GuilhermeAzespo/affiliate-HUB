import { Queue, Worker, type Job } from 'bullmq';
import { getPlatformAccountContext, ingestProduct } from '../domain/offers.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { getAdapter } from '../platforms/registry.js';
import { BULLMQ_PREFIX, getBullConnection } from './connection.js';
import { queueEvents } from './events.js';

export interface DiscoverJobData {
  kind?: 'tick' | 'rule';
  ruleId?: string;
}

let discoverQueue: Queue<DiscoverJobData> | null = null;
let discoverWorker: Worker<DiscoverJobData> | null = null;

export function getDiscoverQueue(): Queue<DiscoverJobData> {
  if (!discoverQueue) {
    discoverQueue = new Queue<DiscoverJobData>('discover', {
      connection: getBullConnection(),
      prefix: BULLMQ_PREFIX,
    });
  }
  return discoverQueue;
}

export async function enqueueRuleNow(ruleId: string): Promise<void> {
  const queue = getDiscoverQueue();
  await queue.add(
    'run-rule',
    { kind: 'rule', ruleId },
    {
      jobId: `rule-manual-${ruleId}-${Date.now()}`,
      removeOnComplete: 50,
      removeOnFail: 100,
    },
  );
}

async function runTick(): Promise<void> {
  const db = getDb();
  const queue = getDiscoverQueue();
  const now = Date.now();

  const rules = await db.searchRule.findMany({
    where: { enabled: true },
  });

  for (const rule of rules) {
    const intervalMs = Math.max(1, rule.intervalMinutes) * 60_000;
    const due = !rule.lastRunAt || now - rule.lastRunAt.getTime() >= intervalMs;
    if (!due) continue;

    const bucket = Math.floor(now / intervalMs);
    await queue.add(
      'run-rule',
      { kind: 'rule', ruleId: rule.id },
      {
        jobId: `rule:${rule.id}:${bucket}`,
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    );
  }
}

async function runRule(ruleId: string): Promise<void> {
  const db = getDb();
  const rule = await db.searchRule.findUnique({ where: { id: ruleId } });
  if (!rule || !rule.enabled) return;

  const adapter = getAdapter(rule.platform);
  if (!adapter?.search) {
    logger.debug({ platform: rule.platform }, '[Discover] Plataforma sem busca automática');
    return;
  }

  const ctx = await getPlatformAccountContext(db, rule.workspaceId, rule.platform);

  try {
    const items = await adapter.search(ctx, {
      keywords: rule.keywords,
      minDiscount: rule.minDiscount,
      minPrice: rule.minPrice,
      maxPrice: rule.maxPrice,
      minRating: rule.minRating,
      minSales: rule.minSales,
      minCommission: rule.minCommission,
      sort: rule.sort,
    });

    let createdCount = 0;
    for (const info of items) {
      const res = await ingestProduct(db, rule.workspaceId, info, 'search', {
        priority: rule.priority,
        searchRuleId: rule.id,
      });
      if (res.created) {
        createdCount++;
        queueEvents.emit('offer:new', {
          workspaceId: rule.workspaceId,
          offerId: res.offer.id,
          platform: info.platform,
          title: info.title,
        });
      }
    }

    await db.searchRule.update({
      where: { id: rule.id },
      data: { lastRunAt: new Date() },
    });

    await db.platformAccount.updateMany({
      where: { workspaceId: rule.workspaceId, platform: rule.platform },
      data: { lastCheckAt: new Date(), lastError: null },
    });

    logger.info(
      { ruleId: rule.id, platform: rule.platform, found: items.length, createdCount },
      '[Discover] Regra executada',
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.platformAccount.updateMany({
      where: { workspaceId: rule.workspaceId, platform: rule.platform },
      data: { lastCheckAt: new Date(), lastError: msg },
    });
    queueEvents.emit('job:error', { queue: 'discover', id: ruleId, message: msg });
    throw err;
  }
}

export async function startDiscoverWorker(): Promise<void> {
  const queue = getDiscoverQueue();

  await queue.upsertJobScheduler(
    'discover-tick',
    { pattern: '*/5 * * * *' },
    { name: 'tick', data: { kind: 'tick' } },
  );

  if (!discoverWorker) {
    discoverWorker = new Worker<DiscoverJobData>(
      'discover',
      async (job: Job<DiscoverJobData>) => {
        if (job.name === 'tick' || job.data.kind === 'tick') {
          await runTick();
          return;
        }
        if (job.data.ruleId) {
          await runRule(job.data.ruleId);
        }
      },
      {
        connection: getBullConnection(),
        prefix: BULLMQ_PREFIX,
        concurrency: 2,
      },
    );

    discoverWorker.on('failed', (job, err) => {
      logger.error({ err, jobId: job?.id }, '[Discover] Job falhou');
    });
  }
}

export async function stopDiscoverWorker(): Promise<void> {
  await discoverWorker?.close();
  discoverWorker = null;
  await discoverQueue?.close();
  discoverQueue = null;
}
