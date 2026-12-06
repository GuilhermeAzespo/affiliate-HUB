import { Queue, Worker } from 'bullmq';
import { syncAllCommissions } from '../domain/commissions.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { BULLMQ_PREFIX, getBullConnection } from './connection.js';

let commissionsQueue: Queue | null = null;
let commissionsWorker: Worker | null = null;

export function getCommissionsQueue(): Queue {
  if (!commissionsQueue) {
    commissionsQueue = new Queue('commissions', {
      connection: getBullConnection(),
      prefix: BULLMQ_PREFIX,
    });
  }
  return commissionsQueue;
}

export async function enqueueCommissionSync(days = 7): Promise<void> {
  await getCommissionsQueue().add(
    'sync-manual',
    { days },
    {
      jobId: `comm-sync-${Date.now()}`,
      removeOnComplete: 30,
      removeOnFail: 50,
    },
  );
}

export async function startCommissionsWorker(): Promise<void> {
  const queue = getCommissionsQueue();

  await queue.upsertJobScheduler(
    'commissions-daily',
    { pattern: '0 4 * * *' },
    { name: 'sync', data: { days: 7 } },
  );

  if (!commissionsWorker) {
    commissionsWorker = new Worker<{ days?: number }>(
      'commissions',
      async (job) => {
        const res = await syncAllCommissions(getDb(), job.data?.days ?? 7);
        logger.info(res, '[Commissions] Sincronização concluída');
      },
      {
        connection: getBullConnection(),
        prefix: BULLMQ_PREFIX,
        concurrency: 1,
      },
    );

    commissionsWorker.on('failed', (job, err) => {
      logger.error({ err, jobId: job?.id }, '[Commissions] Job falhou');
    });
  }
}

export async function stopCommissionsWorker(): Promise<void> {
  await commissionsWorker?.close();
  commissionsWorker = null;
  await commissionsQueue?.close();
  commissionsQueue = null;
}
