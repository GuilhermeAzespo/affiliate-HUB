import { startCommissionsWorker, stopCommissionsWorker } from './commissions.js';
import { startDiscoverWorker, stopDiscoverWorker } from './discover.js';
import { startMaintenanceWorker, stopMaintenanceWorker } from './maintenance.js';
import { startMirrorWorker, stopMirrorWorker } from './mirror.js';
import { startPlannerWorker, stopPlannerWorker } from './planner.js';
import { startSendWorker, stopSendWorker } from './send.js';

export async function startAllQueues(): Promise<void> {
  await startDiscoverWorker();
  await startMirrorWorker();
  await startPlannerWorker();
  await startSendWorker();
  await startMaintenanceWorker();
  await startCommissionsWorker();
}

export async function stopAllQueues(): Promise<void> {
  await Promise.all([
    stopDiscoverWorker(),
    stopMirrorWorker(),
    stopPlannerWorker(),
    stopSendWorker(),
    stopMaintenanceWorker(),
    stopCommissionsWorker(),
  ]);
}
