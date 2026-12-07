import { PlatformSchema, WORKSPACE_PRESETS } from '@ahub/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getDb } from '../../lib/db.js';
import { enqueueRuleNow } from '../../queues/discover.js';
import { requireAuth } from '../auth.js';

const SearchRuleBody = z.object({
  platform: PlatformSchema,
  name: z.string().min(1).max(100),
  keywords: z.array(z.string().min(1)).default([]),
  minDiscount: z.number().int().min(0).max(100).nullable().optional(),
  minPrice: z.number().min(0).nullable().optional(),
  maxPrice: z.number().min(0).nullable().optional(),
  minRating: z.number().min(0).max(5).nullable().optional(),
  minSales: z.number().int().min(0).nullable().optional(),
  minCommission: z.number().min(0).max(1).nullable().optional(),
  sort: z.string().nullable().optional(),
  intervalMinutes: z.number().int().min(15).max(1440).default(180),
  enabled: z.boolean().default(true),
});

export async function registerSearchRuleRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/workspaces/:id/search-rules',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      return getDb().searchRule.findMany({
        where: { workspaceId: req.params.id },
        orderBy: { createdAt: 'desc' },
      });
    },
  );

  r.post(
    '/api/workspaces/:id/search-rules',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: SearchRuleBody,
      },
    },
    async (req, reply) => {
      if (req.body.platform === 'mercadolivre') {
        return reply.code(400).send({
          error:
            'Busca automática no Mercado Livre está desativada para proteger sua conta contra banimentos. Use o conversor de links ou espelhamento.',
        });
      }

      const rule = await getDb().searchRule.create({
        data: {
          workspaceId: req.params.id,
          ...req.body,
        },
      });
      return reply.code(201).send(rule);
    },
  );

  r.patch(
    '/api/workspaces/:id/search-rules/:rid',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), rid: z.string().min(1) }),
        body: SearchRuleBody.partial(),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.searchRule.findFirst({
        where: { id: req.params.rid, workspaceId: req.params.id },
      });
      if (!existing) return reply.code(404).send({ error: 'Regra não encontrada' });

      return db.searchRule.update({
        where: { id: existing.id },
        data: req.body,
      });
    },
  );

  r.delete(
    '/api/workspaces/:id/search-rules/:rid',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1), rid: z.string().min(1) }) },
    },
    async (req) => {
      await getDb().searchRule.deleteMany({
        where: { id: req.params.rid, workspaceId: req.params.id },
      });
      return { ok: true };
    },
  );

  r.post(
    '/api/workspaces/:id/search-rules/:rid/run',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1), rid: z.string().min(1) }) },
    },
    async (req, reply) => {
      const rule = await getDb().searchRule.findFirst({
        where: { id: req.params.rid, workspaceId: req.params.id },
      });
      if (!rule) return reply.code(404).send({ error: 'Regra não encontrada' });

      await enqueueRuleNow(rule.id);
      return { ok: true, queued: true };
    },
  );

  r.post(
    '/api/workspaces/:id/search-rules/apply-preset',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({ preset: z.enum(['tech', 'casa']) }),
      },
    },
    async (req) => {
      const db = getDb();
      const presetDef = WORKSPACE_PRESETS[req.body.preset];
      const existing = await db.searchRule.findMany({
        where: { workspaceId: req.params.id },
        select: { name: true },
      });
      const existingNames = new Set(existing.map((r) => r.name.trim().toLowerCase()));
      const toCreate = presetDef.rules.filter(
        (r) => !existingNames.has(r.name.trim().toLowerCase()),
      );

      if (toCreate.length > 0) {
        await db.searchRule.createMany({
          data: toCreate.map((rule) => ({
            workspaceId: req.params.id,
            platform: rule.platform,
            name: rule.name,
            keywords: rule.keywords,
            minDiscount: rule.minDiscount,
            minPrice: rule.minPrice,
            maxPrice: rule.maxPrice,
            intervalMinutes: rule.intervalMinutes,
            enabled: true,
          })),
        });
      }

      return { ok: true, created: toCreate.length };
    },
  );
}
