import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getPlatformAccountContext } from '../../domain/offers.js';
import { upsertProductAndSnapshot } from '../../domain/products.js';
import { getDb } from '../../lib/db.js';
import { findAdapterForUrl } from '../../platforms/registry.js';
import { requireAuth } from '../auth.js';

export async function registerWatchlistRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/workspaces/:id/watchlist',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      return getDb().watchlistItem.findMany({
        where: { workspaceId: req.params.id },
        include: { product: true },
        orderBy: { createdAt: 'desc' },
      });
    },
  );

  r.post(
    '/api/workspaces/:id/watchlist',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({
          url: z.string().url('Informe uma URL válida'),
          targetPrice: z.number().positive().nullable().optional(),
          dropPercent: z.number().int().min(1).max(95).nullable().optional(),
          autoApprove: z.boolean().default(true),
        }),
      },
    },
    async (req, reply) => {
      const workspaceId = req.params.id;
      const match = await findAdapterForUrl(req.body.url);
      if (!match) {
        return reply.code(400).send({ error: 'URL não reconhecida ou loja não suportada' });
      }

      const db = getDb();
      const ctx = await getPlatformAccountContext(db, workspaceId, match.adapter.id);

      if (match.adapter.id === 'mercadolivre') {
        if (!(await ctx.getAccessToken?.())) {
          return reply.code(400).send({
            error:
              'Para monitorar produtos do Mercado Livre, conecte a API oficial em Plataformas → Mercado Livre. Sem a API, a watchlist de ML fica desligada para não gerar bloqueio.',
          });
        }
        ctx.apiOnly = true;
      }

      const info = await match.adapter.resolveProduct(ctx, match.resolvedUrl);
      if (!info || info.price <= 0) {
        return reply.code(400).send({
          error:
            match.adapter.id === 'mercadolivre'
              ? 'A API do Mercado Livre não retornou preço para este link. Use o link do anúncio (MLB-...) ou da página do produto (/p/MLB...).'
              : 'Não foi possível capturar o preço atual deste produto.',
        });
      }

      const product = await upsertProductAndSnapshot(db, info, 'watchlist');

      const item = await db.watchlistItem.upsert({
        where: {
          workspaceId_productId: {
            workspaceId,
            productId: product.id,
          },
        },
        create: {
          workspaceId,
          productId: product.id,
          targetPrice: req.body.targetPrice ?? null,
          dropPercent: req.body.dropPercent ?? 10,
          autoApprove: req.body.autoApprove,
          active: true,
          baselinePrice: info.price,
          lastCheckedAt: new Date(),
        },
        update: {
          targetPrice: req.body.targetPrice ?? null,
          dropPercent: req.body.dropPercent ?? 10,
          autoApprove: req.body.autoApprove,
          active: true,
          baselinePrice: info.price,
          lastCheckedAt: new Date(),
        },
        include: { product: true },
      });

      return reply.code(201).send(item);
    },
  );

  r.patch(
    '/api/workspaces/:id/watchlist/:wid',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), wid: z.string().min(1) }),
        body: z.object({
          active: z.boolean().optional(),
          targetPrice: z.number().positive().nullable().optional(),
          dropPercent: z.number().int().min(1).max(95).nullable().optional(),
          autoApprove: z.boolean().optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.watchlistItem.findFirst({
        where: { id: req.params.wid, workspaceId: req.params.id },
      });
      if (!existing) return reply.code(404).send({ error: 'Item não encontrado' });

      return db.watchlistItem.update({
        where: { id: existing.id },
        data: req.body,
        include: { product: true },
      });
    },
  );

  r.delete(
    '/api/workspaces/:id/watchlist/:wid',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1), wid: z.string().min(1) }) },
    },
    async (req) => {
      await getDb().watchlistItem.deleteMany({
        where: { id: req.params.wid, workspaceId: req.params.id },
      });
      return { ok: true };
    },
  );
}
