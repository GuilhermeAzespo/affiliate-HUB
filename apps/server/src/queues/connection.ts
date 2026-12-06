import type { ConnectionOptions } from 'bullmq';
import { createRedisConnection } from '../lib/redis.js';

export const BULLMQ_PREFIX = 'ahub';

export function getBullConnection(): ConnectionOptions {
  return createRedisConnection() as unknown as ConnectionOptions;
}
