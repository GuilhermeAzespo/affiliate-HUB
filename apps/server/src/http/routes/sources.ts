import { RewriteModeSchema, SourceFiltersSchema, SourceTypeSchema } from '@ahub/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getDb } from '../../lib/db.js';
import { requireAuth } from '../auth.js';

export async function registerSourceRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/workspaces/:id/sources',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      const sources = await getDb().source.findMany({
        where: { workspaceId: req.params.id },
        orderBy: { createdAt: 'desc' },
      });

      return sources.map((src) => ({
        ...src,
        filters: SourceFiltersSchema.parse(src.filters ?? {}),
      }));
    },
  );

  r.post(
    '/api/workspaces/:id/sources',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({
          type: SourceTypeSchema,
          externalId: z.string().min(1),
          name: z.string().min(1).max(120),
          active: z.boolean().default(true),
          autoApprove: z.boolean().default(false),
          rewriteMode: RewriteModeSchema.default('keep_text'),
          filters: z.record(z.string(), z.unknown()).optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const workspaceId = req.params.id;
      const externalId = req.body.externalId.trim();

      // Anti-loop: impede cadastrar como fonte um canal de saída ativo do mesmo workspace
      if (req.body.type === 'whatsapp_group') {
        const conflict = await db.channel.findFirst({
          where: {
            workspaceId,
            type: 'whatsapp_group',
            externalId,
            active: true,
          },
        });
        if (conflict) {
          return reply.code(400).send({
            error:
              'Este grupo já está cadastrado como Canal de saída neste workspace (anti-loop).',
          });
        }
      }

      const filters = SourceFiltersSchema.parse(req.body.filters ?? {});
      const source = await db.source.upsert({
        where: {
          workspaceId_type_externalId: {
            workspaceId,
            type: req.body.type,
            externalId,
          },
        },
        create: {
          workspaceId,
          type: req.body.type,
          externalId,
          name: req.body.name.trim(),
          active: req.body.active,
          autoApprove: req.body.autoApprove,
          rewriteMode: req.body.rewriteMode,
          filters: filters as never,
        },
        update: {
          name: req.body.name.trim(),
          active: req.body.active,
          autoApprove: req.body.autoApprove,
          rewriteMode: req.body.rewriteMode,
          filters: filters as never,
        },
      });

      return reply.code(201).send(source);
    },
  );

  r.patch(
    '/api/workspaces/:id/sources/:sid',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), sid: z.string().min(1) }),
        body: z.object({
          name: z.string().min(1).max(120).optional(),
          active: z.boolean().optional(),
          autoApprove: z.boolean().optional(),
          rewriteMode: RewriteModeSchema.optional(),
          filters: z.record(z.string(), z.unknown()).optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.source.findFirst({
        where: { id: req.params.sid, workspaceId: req.params.id },
      });
      if (!existing) return reply.code(404).send({ error: 'Fonte não encontrada' });

      const nextFilters = req.body.filters
        ? SourceFiltersSchema.parse({
            ...SourceFiltersSchema.parse(existing.filters ?? {}),
            ...req.body.filters,
          })
        : undefined;

      return db.source.update({
        where: { id: existing.id },
        data: {
          ...(req.body.name ? { name: req.body.name.trim() } : {}),
          ...(req.body.active != null ? { active: req.body.active } : {}),
          ...(req.body.autoApprove != null ? { autoApprove: req.body.autoApprove } : {}),
          ...(req.body.rewriteMode ? { rewriteMode: req.body.rewriteMode } : {}),
          ...(nextFilters ? { filters: nextFilters as never } : {}),
        },
      });
    },
  );

  r.delete(
    '/api/workspaces/:id/sources/:sid',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1), sid: z.string().min(1) }) },
    },
    async (req) => {
      await getDb().source.deleteMany({
        where: { id: req.params.sid, workspaceId: req.params.id },
      });
      return { ok: true };
    },
  );
}
