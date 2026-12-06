import { startDiscoverWorker, stopDiscoverWorker } from './discover.js';
import { startMaintenanceWorker, stopMaintenanceWorker } from './maintenance.js';
import { startPlannerWorker, stopPlannerWorker } from './planner.js';
import { startSendWorker, stopSendWorker } from './send.js';

export async function startAllQueues(): Promise<void> {
  await startDiscoverWorker();
  await startPlannerWorker();
  await startSendWorker();
  await startMaintenanceWorker();
}

export async function stopAllQueues(): Promise<void> {
  await Promise.all([
    stopDiscoverWorker(),
    stopPlannerWorker(),
    stopSendWorker(),
    stopMaintenanceWorker(),
  ]);
}
