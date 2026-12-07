import { telegramUserClient } from './channels/telegram/userClient.js';
import { handleIncomingWaMessage } from './channels/whatsapp/commands.js';
import { waManager } from './channels/whatsapp/manager.js';
import { loadEnv } from './config/env.js';
import { restoreSnapshotIfDbEmpty } from './domain/backup.js';
import { buildApp } from './http/app.js';
import { seedAdminUser } from './http/auth.js';
import { closeDb, getDb } from './lib/db.js';
import { logger } from './lib/logger.js';
import { closeRedis, getRedis } from './lib/redis.js';
import { startAllQueues, stopAllQueues } from './queues/index.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const db = getDb();
  getRedis();

  await seedAdminUser(db, env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
  await restoreSnapshotIfDbEmpty(db);

  waManager.setMessageHandler(handleIncomingWaMessage);
  const workspaces = await db.workspace.findMany({ select: { id: true } });

  const app = await buildApp();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Encerrando servidor...');
    await stopAllQueues();
    await waManager.closeAll();
    await telegramUserClient.close();
    await app.close();
    await closeRedis();
    await closeDb();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  logger.info(`Afiliado HUB v2 rodando na porta ${env.PORT}`);

  void waManager.reconnectAll(workspaces.map((w) => w.id)).catch((err) => {
    logger.warn({ err }, '[WA] Falha ao reconectar sessões no boot');
  });

  void telegramUserClient.reconnectFromDb().catch((err) => {
    logger.warn({ err }, '[Telegram User] Falha ao reconectar sessão salva no boot');
  });

  await startAllQueues();
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Erro fatal na inicialização');
  process.exit(1);
});
