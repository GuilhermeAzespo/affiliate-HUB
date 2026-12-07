import fs from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { scheduleConfigBackup } from '../domain/backup.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerChannelRoutes } from './routes/channels.js';
import { registerGlobalRoutes } from './routes/global.js';
import { registerOfferRoutes } from './routes/offers.js';
import { registerPlatformRoutes } from './routes/platforms.js';
import { registerRedirectRoutes } from './routes/redirect.js';
import { registerSearchRuleRoutes } from './routes/searchRules.js';
import { registerSourceRoutes } from './routes/sources.js';
import { registerTelegramRoutes } from './routes/telegram.js';
import { registerWatchlistRoutes } from './routes/watchlist.js';
import { registerWhatsappRoutes } from './routes/whatsapp.js';
import { registerWorkspaceRoutes } from './routes/workspaces.js';
import { registerWsRoutes } from './ws.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: logger as unknown as FastifyBaseLogger,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '15 minutes',
    allowList: (req) => !req.url.startsWith('/api'),
  });
  await app.register(websocket);

  app.get('/healthz', async (_req, reply) => {
    try {
      await getDb().$queryRaw`SELECT 1`;
      const pong = await getRedis().ping();
      if (pong !== 'PONG') {
        throw new Error(`Redis ping inesperado: ${pong}`);
      }
      return { status: 'ok', db: 'ok', redis: 'ok', ts: Date.now() };
    } catch (err) {
      logger.error({ err }, '[Healthz] Falha na verificação');
      return reply.code(503).send({ status: 'error' });
    }
  });

  await registerRedirectRoutes(app);
  await registerAuthRoutes(app);
  await registerWorkspaceRoutes(app);
  await registerPlatformRoutes(app);
  await registerSearchRuleRoutes(app);
  await registerWhatsappRoutes(app);
  await registerChannelRoutes(app);
  await registerSourceRoutes(app);
  await registerOfferRoutes(app);
  await registerWatchlistRoutes(app);
  await registerTelegramRoutes(app);
  await registerAnalyticsRoutes(app);
  await registerGlobalRoutes(app);
  await registerWsRoutes(app);

  app.addHook('onResponse', (req, reply, done) => {
    if (
      reply.statusCode < 400 &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      (req.url.startsWith('/api/workspaces') || req.url.startsWith('/api/telegram'))
    ) {
      const allowEmpty =
        req.method === 'DELETE' && /^\/api\/workspaces\/[^/?]+$/.test(req.url);
      scheduleConfigBackup(getDb(), { allowEmpty });
    }
    done();
  });

  // Frontend estático (quando buildado em apps/web/dist)
  const webDist = path.resolve(process.cwd(), '../web/dist');
  const altWebDist = path.resolve(process.cwd(), 'apps/web/dist');
  const resolvedDist = fs.existsSync(path.join(webDist, 'index.html'))
    ? webDist
    : fs.existsSync(path.join(altWebDist, 'index.html'))
      ? altWebDist
      : null;

  if (resolvedDist) {
    await app.register(fastifyStatic, {
      root: resolvedDist,
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (
        req.url.startsWith('/api') ||
        req.url.startsWith('/ws') ||
        req.url.startsWith('/r/')
      ) {
        return reply.code(404).send({ error: 'Rota não encontrada' });
      }
      return reply.sendFile('index.html');
    });
  } else {
    app.get('/', async () => ({
      name: 'Afiliado HUB v2',
      status: 'running',
      hint: 'Frontend ainda não buildado (Fase 2)',
    }));
  }

  return app;
}
