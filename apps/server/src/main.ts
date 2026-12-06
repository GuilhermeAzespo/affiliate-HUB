import Fastify from 'fastify';
import { getEnv, loadEnv } from './config/env.js';
import { closeDb, getDb } from './lib/db.js';
import { logger } from './lib/logger.js';
import { closeRedis, getRedis } from './lib/redis.js';

async function bootstrap() {
  const env = loadEnv();
  const db = getDb();
  const redis = getRedis();

  const app = Fastify({
    loggerInstance: logger,
  });

  app.get('/healthz', async (_req, reply) => {
    try {
      await db.$queryRaw`SELECT 1`;
      const pong = await redis.ping();
      if (pong !== 'PONG') {
        throw new Error(`Redis ping inesperado: ${pong}`);
      }
      return { status: 'ok', db: 'ok', redis: 'ok', ts: Date.now() };
    } catch (err) {
      logger.error({ err }, '[Healthz] Falha na verificação');
      return reply.code(503).send({ status: 'error' });
    }
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Encerrando servidor...');
    await app.close();
    await closeRedis();
    await closeDb();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  logger.info(`Afiliado HUB v2 rodando na porta ${getEnv().PORT}`);
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Erro fatal na inicialização');
  process.exit(1);
});
