import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { resolveAndTrackClick } from '../../domain/shortener.js';
import { getDb } from '../../lib/db.js';

export async function registerRedirectRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/r/:code',
    {
      schema: {
        params: z.object({
          code: z.string().min(4).max(32),
        }),
      },
    },
    async (req, reply) => {
      const salt = (() => {
        try {
          return getEnv().SESSION_SECRET;
        } catch {
          return 'ahub';
        }
      })();

      const targetUrl = await resolveAndTrackClick(getDb(), req.params.code, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        salt,
      });

      if (!targetUrl) {
        return reply.code(404).send({ error: 'Link não encontrado' });
      }

      return reply.code(302).header('Location', targetUrl).send();
    },
  );
}
