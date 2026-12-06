import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { telegramBotManager } from '../../channels/telegram/bot.js';
import { telegramUserClient } from '../../channels/telegram/userClient.js';
import { requireAuth } from '../auth.js';

export async function registerTelegramRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get('/api/telegram/status', { preHandler: [requireAuth] }, async () => {
    const bot = await telegramBotManager.getBotStatus();
    const user = telegramUserClient.getStatus();
    return { bot, user };
  });

  r.put(
    '/api/telegram/bot',
    {
      preHandler: [requireAuth],
      schema: {
        body: z.object({
          token: z.string().min(10, 'Token inválido'),
        }),
      },
    },
    async (req, reply) => {
      try {
        return await telegramBotManager.saveBotToken(req.body.token);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Token do bot Telegram inválido',
        });
      }
    },
  );

  r.delete('/api/telegram/bot', { preHandler: [requireAuth] }, async () => {
    await telegramBotManager.clearBotToken();
    return { ok: true };
  });

  r.post(
    '/api/telegram/user/start-login',
    {
      preHandler: [requireAuth],
      schema: {
        body: z.object({
          apiId: z.coerce.number().int().positive().optional(),
          apiHash: z.string().min(8).optional(),
          phone: z.string().min(8),
        }),
      },
    },
    async (req, reply) => {
      try {
        return await telegramUserClient.startLogin(req.body);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Erro ao iniciar login no Telegram',
        });
      }
    },
  );

  r.post(
    '/api/telegram/user/confirm-code',
    {
      preHandler: [requireAuth],
      schema: {
        body: z.object({
          code: z.string().optional(),
          password: z.string().optional(),
        }),
      },
    },
    async (req, reply) => {
      try {
        return await telegramUserClient.confirmCode(req.body);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Código ou senha inválidos',
        });
      }
    },
  );

  r.post('/api/telegram/user/disconnect', { preHandler: [requireAuth] }, async () => {
    await telegramUserClient.disconnect();
    return { ok: true };
  });

  r.get('/api/telegram/user/dialogs', { preHandler: [requireAuth] }, async (_req, reply) => {
    try {
      return await telegramUserClient.listDialogs();
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Telegram User não conectado',
      });
    }
  });
}
