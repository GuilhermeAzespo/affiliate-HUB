import EventEmitter from 'node:events';

export interface AppQueueEvents {
  'offer:new': [{ workspaceId: string; offerId: string; platform: string; title: string }];
  'dispatch:sent': [{ workspaceId: string; channelId: string; offerId: string; dispatchId: string }];
  'job:error': [{ queue: string; id?: string; message: string }];
}

class QueueEventBus extends EventEmitter {
  override emit<K extends keyof AppQueueEvents>(event: K, ...args: AppQueueEvents[K]): boolean {
    return super.emit(event, ...args);
  }

  override on<K extends keyof AppQueueEvents>(
    event: K,
    listener: (...args: AppQueueEvents[K]) => void,
  ): this {
    return super.on(event, listener);
  }
}

export const queueEvents = new QueueEventBus();
