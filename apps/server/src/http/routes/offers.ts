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
          searchRuleId: z.string().min(1).optional(),
          search: z.string().optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(30),
        }),
      },
    },
    async (req) => {
      const db = getDb();
      const { status, platform, minScore, searchRuleId, search, page, limit } = req.query;

      const where = {
        workspaceId: req.params.id,
        ...(status ? { status } : {}),
        ...(searchRuleId ? { searchRuleId } : {}),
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
            searchRule: { select: { id: true, name: true, priority: true } },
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
          title: z.string().min(1).max(300).optional(),
          imageUrl: z.string().url().nullable().optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.offer.findFirst({
        where: { id: req.params.oid, workspaceId: req.params.id },
      });
      if (!existing) return reply.code(404).send({ error: 'Oferta não encontrada' });

      const { title, imageUrl, ...offerFields } = req.body;

      if (title !== undefined || imageUrl !== undefined) {
        await db.product.update({
          where: { id: existing.productId },
          data: {
            ...(title !== undefined ? { title: title.trim() } : {}),
            ...(imageUrl !== undefined ? { imageUrl } : {}),
          },
        });
      }

      const nextPrice = offerFields.price ?? existing.price;
      const nextOriginalPrice =
        offerFields.originalPrice !== undefined
          ? offerFields.originalPrice
          : existing.originalPrice;

      let platformDiscount = existing.platformDiscount;
      if (offerFields.price !== undefined || offerFields.originalPrice !== undefined) {
        platformDiscount =
          nextOriginalPrice != null && nextPrice > 0 && nextOriginalPrice > nextPrice
            ? Math.round((1 - nextPrice / nextOriginalPrice) * 100)
            : null;
      }

      return db.offer.update({
        where: { id: existing.id },
        data: {
          ...offerFields,
          ...(offerFields.price !== undefined || offerFields.originalPrice !== undefined
            ? { platformDiscount }
            : {}),
        },
        include: { product: true },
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
          action: z.enum(['approve', 'reject', 'prioritize']),
          priority: z.number().int().min(0).max(1000).optional(),
          ids: z.array(z.string().min(1)).min(1).max(500).optional(),
          allMatching: z.boolean().optional(),
          filters: z
            .object({
              status: OfferStatusSchema.optional(),
              platform: PlatformSchema.optional(),
              minScore: z.number().int().min(0).max(100).optional(),
              searchRuleId: z.string().min(1).optional(),
              search: z.string().optional(),
            })
            .optional(),
        }),
      },
    },
    async (req, reply) => {
      const { action, priority, ids, allMatching, filters } = req.body;
      if ((!ids || ids.length === 0) && allMatching !== true) {
        return reply
          .code(400)
          .send({ error: 'Informe ids ou allMatching: true para ação em massa' });
      }

      const data =
        action === 'prioritize'
          ? { priority: priority ?? 100 }
          : { status: action === 'approve' ? ('approved' as const) : ('rejected' as const) };

      const where =
        ids && ids.length > 0
          ? {
              workspaceId: req.params.id,
              id: { in: ids },
              ...(action === 'prioritize' ? {} : { status: { not: 'sent' as const } }),
              ...(action === 'approve' ? { price: { gt: 0 } } : {}),
            }
          : {
              workspaceId: req.params.id,
              ...(action === 'prioritize'
                ? filters?.status
                  ? { status: filters.status }
                  : { status: { in: ['pending' as const, 'approved' as const] } }
                : {
                    status:
                      filters?.status && filters.status !== 'sent'
                        ? filters.status
                        : ('pending' as const),
                  }),
              ...(action === 'approve' ? { price: { gt: 0 } } : {}),
              ...(filters?.searchRuleId ? { searchRuleId: filters.searchRuleId } : {}),
              ...(filters?.minScore != null && filters.minScore > 0
                ? { dealScore: { gte: filters.minScore } }
                : {}),
              ...(filters?.platform || filters?.search
                ? {
                    product: {
                      ...(filters.platform ? { platform: filters.platform } : {}),
                      ...(filters.search
                        ? { title: { contains: filters.search, mode: 'insensitive' as const } }
                        : {}),
                    },
                  }
                : {}),
            };

      const res = await getDb().offer.updateMany({
        where,
        data,
      });
      return { ok: true, count: res.count };
    },
  );
}
