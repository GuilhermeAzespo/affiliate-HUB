import { OfferStatusSchema, PlatformSchema, type Platform } from '@ahub/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { generateOfferAiCopy } from '../../domain/ai.js';
import { parseWorkspaceSettings } from '../../domain/offers.js';
import { getDb } from '../../lib/db.js';
import { enqueueSendDispatch } from '../../queues/send.js';
import { requireAuth } from '../auth.js';

export async function registerOfferRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/workspaces/:id/offers',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        querystring: z.object({
          status: OfferStatusSchema.optional(),
          platform: PlatformSchema.optional(),
          minScore: z.coerce.number().int().min(0).max(100).optional(),
          search: z.string().optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(30),
        }),
      },
    },
    async (req) => {
      const db = getDb();
      const { status, platform, minScore, search, page, limit } = req.query;

      const where = {
        workspaceId: req.params.id,
        ...(status ? { status } : {}),
        ...(minScore != null ? { dealScore: { gte: minScore } } : {}),
        ...(platform || search
          ? {
              product: {
                ...(platform ? { platform } : {}),
                ...(search ? { title: { contains: search, mode: 'insensitive' as const } } : {}),
              },
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        db.offer.findMany({
          where,
          include: {
            product: true,
            dispatches: {
              select: { id: true, channelId: true, status: true, sentAt: true, error: true },
            },
          },
          orderBy: [{ priority: 'desc' }, { dealScore: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        db.offer.count({ where }),
      ]);

      return { items, total, page, limit };
    },
  );

  r.patch(
    '/api/workspaces/:id/offers/:oid',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), oid: z.string().min(1) }),
        body: z.object({
          status: OfferStatusSchema.optional(),
          copy: z.string().max(1500).nullable().optional(),
          coupon: z.string().max(80).nullable().optional(),
          priority: z.number().int().min(0).max(1000).optional(),
          price: z.number().positive().optional(),
          originalPrice: z.number().positive().nullable().optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.offer.findFirst({
        where: { id: req.params.oid, workspaceId: req.params.id },
      });
      if (!existing) return reply.code(404).send({ error: 'Oferta não encontrada' });

      const nextPrice = req.body.price ?? existing.price;
      const nextOriginalPrice =
        req.body.originalPrice !== undefined ? req.body.originalPrice : existing.originalPrice;

      let platformDiscount = existing.platformDiscount;
      if (req.body.price !== undefined || req.body.originalPrice !== undefined) {
        platformDiscount =
          nextOriginalPrice != null && nextPrice > 0 && nextOriginalPrice > nextPrice
            ? Math.round((1 - nextPrice / nextOriginalPrice) * 100)
            : null;
      }

      return db.offer.update({
        where: { id: existing.id },
        data: {
          ...req.body,
          ...(req.body.price !== undefined || req.body.originalPrice !== undefined
            ? { platformDiscount }
            : {}),
        },
      });
    },
  );

  r.post(
    '/api/workspaces/:id/offers/:oid/send-now',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), oid: z.string().min(1) }),
        body: z
          .object({
            channelIds: z.array(z.string().min(1)).optional(),
          })
          .optional(),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const workspaceId = req.params.id;

      const offer = await db.offer.findFirst({
        where: { id: req.params.oid, workspaceId },
      });
      if (!offer) return reply.code(404).send({ error: 'Oferta não encontrada' });

      const channels = await db.channel.findMany({
        where: {
          workspaceId,
          active: true,
          ...(req.body?.channelIds?.length ? { id: { in: req.body.channelIds } } : {}),
        },
      });

      if (channels.length === 0) {
        return reply.code(400).send({ error: 'Nenhum canal ativo selecionado/cadastrado' });
      }

      await db.offer.update({
        where: { id: offer.id },
        data: { status: 'approved', priority: Math.max(offer.priority, 100) },
      });

      let queued = 0;
      for (const [idx, ch] of channels.entries()) {
        const existingDispatch = await db.dispatch.findUnique({
          where: { offerId_channelId: { offerId: offer.id, channelId: ch.id } },
        });
        if (existingDispatch) continue;

        const dispatch = await db.dispatch.create({
          data: {
            offerId: offer.id,
            channelId: ch.id,
            status: 'queued',
            scheduledFor: new Date(),
          },
        });
        await enqueueSendDispatch(dispatch.id, idx * 8000);
        queued++;
      }

      return { ok: true, queued };
    },
  );

  r.post(
    '/api/workspaces/:id/offers/:oid/generate-copy',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), oid: z.string().min(1) }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const offer = await db.offer.findFirst({
        where: { id: req.params.oid, workspaceId: req.params.id },
        include: { product: true, workspace: true },
      });
      if (!offer) return reply.code(404).send({ error: 'Oferta não encontrada' });

      const settings = parseWorkspaceSettings(offer.workspace.settings);
      const generated = await generateOfferAiCopy({
        title: offer.product.title,
        category: offer.product.category,
        platform: offer.product.platform as Platform,
        tone: settings.ai.tone,
      });

      if (!generated) {
        return reply.code(400).send({
          error:
            'Não foi possível gerar copy com IA. Verifique se GEMINI_API_KEY está configurada no servidor.',
        });
      }

      await db.offer.update({
        where: { id: offer.id },
        data: { copy: generated.copy },
      });

      return generated;
    },
  );

  r.post(
    '/api/workspaces/:id/offers/bulk',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({
          action: z.enum(['approve', 'reject']),
          ids: z.array(z.string().min(1)).min(1).max(200),
        }),
      },
    },
    async (req) => {
      const status = req.body.action === 'approve' ? 'approved' : 'rejected';
      const res = await getDb().offer.updateMany({
        where: {
          workspaceId: req.params.id,
          id: { in: req.body.ids },
        },
        data: { status },
      });
      return { ok: true, count: res.count };
    },
  );
}
