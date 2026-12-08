import { PlatformSchema, WORKSPACE_PRESETS } from '@ahub/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getPlatformAccountContext } from '../../domain/offers.js';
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
  priority: z.number().int().min(0).max(1000).default(0),
  enabled: z.boolean().default(true),
});

const ML_API_REQUIRED =
  'Busca no Mercado Livre só funciona com a API oficial conectada (Plataformas → Mercado Livre — API oficial). Sem ela a busca fica desligada para proteger sua conta.';

async function hasMlApi(workspaceId: string): Promise<boolean> {
  const ctx = await getPlatformAccountContext(getDb(), workspaceId, 'mercadolivre');
  return Boolean(await ctx.getAccessToken?.());
}

async function applyPriorityToRuleOffers(
  workspaceId: string,
  rule: { id: string; keywords: string[] },
  priority: number,
): Promise<number> {
  const db = getDb();
  const keywordFilters = rule.keywords
    .map((kw) => kw.trim())
    .filter(Boolean)
    .map((kw) => ({ product: { title: { contains: kw, mode: 'insensitive' as const } } }));

  const where = {
    workspaceId,
    status: { in: ['pending' as const, 'approved' as const] },
    OR: [
      { searchRuleId: rule.id },
      ...(keywordFilters.length > 0
        ? [{ searchRuleId: null, OR: keywordFilters }]
        : []),
    ],
  };

  const res = await db.offer.updateMany({
    where,
    data: { priority },
  });
  return res.count;
}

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
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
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
      if (req.body.platform === 'mercadolivre' && !(await hasMlApi(req.params.id))) {
        return reply.code(400).send({ error: ML_API_REQUIRED });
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

      const nextPlatform = req.body.platform ?? existing.platform;
      const turningOn = req.body.enabled === true || req.body.platform === 'mercadolivre';
      if (nextPlatform === 'mercadolivre' && turningOn && !(await hasMlApi(req.params.id))) {
        return reply.code(400).send({ error: ML_API_REQUIRED });
      }

      const updated = await db.searchRule.update({
        where: { id: existing.id },
        data: req.body,
      });

      if (req.body.priority !== undefined && req.body.priority !== existing.priority) {
        await applyPriorityToRuleOffers(
          req.params.id,
          { id: updated.id, keywords: updated.keywords },
          updated.priority,
        );
      }

      return updated;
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
    '/api/workspaces/:id/search-rules/:rid/prioritize-offers',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), rid: z.string().min(1) }),
        body: z
          .object({
            priority: z.number().int().min(0).max(1000).optional(),
          })
          .optional(),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.searchRule.findFirst({
        where: { id: req.params.rid, workspaceId: req.params.id },
      });
      if (!existing) return reply.code(404).send({ error: 'Regra não encontrada' });

      const targetPriority = req.body?.priority ?? existing.priority;
      if (targetPriority !== existing.priority) {
        await db.searchRule.update({
          where: { id: existing.id },
          data: { priority: targetPriority },
        });
      }

      const updated = await applyPriorityToRuleOffers(
        req.params.id,
        { id: existing.id, keywords: existing.keywords },
        targetPriority,
      );

      return { ok: true, updated, priority: targetPriority };
    },
  );

  r.post(
    '/api/workspaces/:id/search-rules/apply-preset',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({ preset: z.enum(['tech', 'casa', 'natal']) }),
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
            priority: rule.priority ?? 0,
            enabled: true,
          })),
        });
      }

      return { ok: true, created: toCreate.length };
    },
  );
}
