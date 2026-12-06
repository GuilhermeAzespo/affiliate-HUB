import { Queue, Worker } from 'bullmq';
import { expireOldOffers } from '../domain/offers.js';
import { checkDueWatchlistItems } from '../domain/watchlist.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { BULLMQ_PREFIX, getBullConnection } from './connection.js';

let maintenanceQueue: Queue | null = null;
let maintenanceWorker: Worker | null = null;

export async function runMaintenance(): Promise<void> {
  const db = getDb();
  const expiredCount = await expireOldOffers(db);

  const snapshotCutoff = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
  const pruned = await db.priceSnapshot.deleteMany({
    where: { capturedAt: { lt: snapshotCutoff } },
  });

  const watchlistTriggered = await checkDueWatchlistItems(db);

  logger.info(
    { expiredCount, prunedSnapshots: pruned.count, watchlistTriggered },
    '[Maintenance] Limpeza e watchlist executadas',
  );
}

export async function startMaintenanceWorker(): Promise<void> {
  if (!maintenanceQueue) {
    maintenanceQueue = new Queue('maintenance', {
      connection: getBullConnection(),
      prefix: BULLMQ_PREFIX,
    });
  }

  await maintenanceQueue.upsertJobScheduler(
    'maintenance-hourly',
    { pattern: '0 * * * *' },
    { name: 'cleanup', data: {} },
  );

  if (!maintenanceWorker) {
    maintenanceWorker = new Worker(
      'maintenance',
      async () => {
        await runMaintenance();
      },
      {
        connection: getBullConnection(),
        prefix: BULLMQ_PREFIX,
        concurrency: 1,
      },
    );

    maintenanceWorker.on('failed', (job, err) => {
      logger.error({ err, jobId: job?.id }, '[Maintenance] Job falhou');
    });
  }
}

export async function stopMaintenanceWorker(): Promise<void> {
  await maintenanceWorker?.close();
  maintenanceWorker = null;
  await maintenanceQueue?.close();
  maintenanceQueue = null;
}
