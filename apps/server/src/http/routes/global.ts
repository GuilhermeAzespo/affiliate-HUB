import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { waManager } from '../../channels/whatsapp/manager.js';
import { exportConfigSnapshot, importConfigSnapshot } from '../../domain/backup.js';
import { convertUrl } from '../../domain/converter.js';
import { getProductHistory } from '../../domain/products.js';
import { getDb } from '../../lib/db.js';
import { requireAuth } from '../auth.js';

export async function registerGlobalRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/api/convert',
    {
      preHandler: [requireAuth],
      schema: {
        body: z.object({
          workspaceId: z.string().min(1),
          url: z.string().min(3).max(2000),
          coupon: z.string().max(80).nullable().optional(),
          approve: z.boolean().optional(),
          title: z.string().max(300).nullable().optional(),
          price: z.number().positive().nullable().optional(),
          originalPrice: z.number().positive().nullable().optional(),
          imageUrl: z.string().url().nullable().optional(),
        }),
      },
    },
    async (req, reply) => {
      try {
        const result = await convertUrl(getDb(), req.body.workspaceId, req.body.url, {
          coupon: req.body.coupon,
          approve: req.body.approve,
          priority: req.body.approve ? 100 : 0,
          rawText: req.body.url,
          titleHint: req.body.title,
          priceHint: req.body.price,
          originalPriceHint: req.body.originalPrice,
          imageUrlHint: req.body.imageUrl,
        });
        return result;
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Erro ao converter URL',
        });
      }
    },
  );

  r.get(
    '/api/products/:id',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req, reply) => {
      const db = getDb();
      const since90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

      const product = await db.product.findUnique({
        where: { id: req.params.id },
        include: {
          snapshots: {
            where: { capturedAt: { gte: since90d } },
            orderBy: { capturedAt: 'asc' },
          },
        },
      });
      if (!product) return reply.code(404).send({ error: 'Produto não encontrado' });

      const history30d = await getProductHistory(db, product.id, 30);

      return {
        ...product,
        history30d,
      };
    },
  );

  r.get('/api/stats', { preHandler: [requireAuth] }, async () => {
    const db = getDb();
    const todayStart = DateTime.now().setZone('America/Sao_Paulo').startOf('day').toJSDate();
    const last7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [
      workspacesCount,
      offersByStatus,
      sentToday,
      queuedDispatches,
      recentSentDispatches,
    ] = await Promise.all([
      db.workspace.count(),
      db.offer.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      db.dispatch.count({
        where: { status: 'sent', sentAt: { gte: todayStart } },
      }),
      db.dispatch.count({
        where: { status: 'queued' },
      }),
      db.dispatch.findMany({
        where: { status: 'sent', sentAt: { gte: last7d } },
        select: {
          channelId: true,
          channel: { select: { name: true } },
          offer: { select: { product: { select: { platform: true } } } },
        },
      }),
    ]);

    const byPlatform: Record<string, number> = {};
    const byChannelMap = new Map<string, { channelId: string; name: string; count: number }>();

    for (const d of recentSentDispatches) {
      const plat = d.offer.product.platform;
      byPlatform[plat] = (byPlatform[plat] ?? 0) + 1;

      const ch = byChannelMap.get(d.channelId) ?? {
        channelId: d.channelId,
        name: d.channel.name,
        count: 0,
      };
      ch.count += 1;
      byChannelMap.set(d.channelId, ch);
    }

    return {
      workspacesCount,
      sentToday,
      queuedDispatches,
      offersByStatus: Object.fromEntries(
        offersByStatus.map((row) => [row.status, row._count._all]),
      ),
      sentLast7dByPlatform: byPlatform,
      sentLast7dByChannel: Array.from(byChannelMap.values()),
    };
  });

  r.get('/api/backup/export', { preHandler: [requireAuth] }, async () => {
    return exportConfigSnapshot(getDb());
  });

  r.post('/api/backup/import', { preHandler: [requireAuth] }, async (req, reply) => {
    try {
      const db = getDb();
      const res = await importConfigSnapshot(db, req.body);
      const workspaces = await db.workspace.findMany({ select: { id: true } });
      void waManager.reconnectAll(workspaces.map((w) => w.id)).catch(() => {});
      return { ok: true, workspacesRestored: res.workspacesRestored };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Falha ao importar backup',
      });
    }
  });
}
