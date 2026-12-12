import path from 'node:path';
import { NotificationConfigStore } from './config-store.js';
import { NotificationDeliveryLogger } from './delivery-logger.js';
import { NotificationManager } from './manager.js';
import { NotificationScheduler } from './scheduler.js';

export function createNotificationSystem({ dataDir, secret, users, subscriptions, saveDb, now = Date.now, fetchImpl = globalThis.fetch, schedulerIntervalMs = 60000, queueIntervalMs = 5000 }) {
  const dir = path.join(dataDir, 'notifications');
  const config = new NotificationConfigStore({ dir, secret });
  const logger = new NotificationDeliveryLogger({ file: path.join(dir, 'deliveries.json'), now });
  const manager = new NotificationManager({ config, logger, users, now, fetchImpl });
  const scheduler = new NotificationScheduler({ users, subscriptions, manager, save: saveDb, now, intervalMs: schedulerIntervalMs });
  return {
    config, logger, manager, scheduler,
    start() { manager.start(queueIntervalMs); scheduler.start(); },
    stop() { manager.stop(); scheduler.stop(); },
  };
}

export * from './events.js';
export * from './providers.js';
export * from './errors.js';
export * from './template-service.js';
export * from './delivery-logger.js';
export * from './config-store.js';
