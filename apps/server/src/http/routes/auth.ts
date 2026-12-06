import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { getDb } from '../../lib/db.js';
import {
  requireAuth,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionToken,
  verifyUserPassword,
} from '../auth.js';

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/api/auth/login',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '15 minutes',
        },
      },
      schema: {
        body: z.object({
          email: z.string().email(),
          password: z.string().min(1),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const user = await db.user.findUnique({ where: { email: req.body.email } });
      if (!user) {
        return reply.code(401).send({ error: 'Credenciais inválidas' });
      }

      const valid = await verifyUserPassword(user.passwordHash, req.body.password);
      if (!valid) {
        return reply.code(401).send({ error: 'Credenciais inválidas' });
      }

      const env = getEnv();
      const token = signSessionToken(
        { userId: user.id, email: user.email },
        env.SESSION_SECRET,
      );

      reply.setCookie(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.NODE_ENV === 'production',
        path: '/',
        maxAge: SESSION_TTL_SECONDS,
      });

      return { user: { id: user.id, email: user.email } };
    },
  );

  r.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  r.get('/api/auth/me', { preHandler: [requireAuth] }, async (req) => {
    return { user: req.userSession };
  });
}
