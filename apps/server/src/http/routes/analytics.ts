import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { matchSubIdToChannel } from '../../domain/commissions.js';
import { getDb } from '../../lib/db.js';
import { enqueueCommissionSync } from '../../queues/commissions.js';
import { requireAuth } from '../auth.js';

export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/analytics',
    {
      preHandler: [requireAuth],
      schema: {
        querystring: z.object({
          days: z.coerce.number().int().min(1).max(90).default(30),
        }),
      },
    },
    async (req) => {
      const db = getDb();
      const days = req.query.days;
      const nowBr = DateTime.now().setZone('America/Sao_Paulo');
      const todayStart = nowBr.startOf('day').toJSDate();
      const since = nowBr.minus({ days: days - 1 }).startOf('day').toJSDate();

      const [
        sentToday,
        activeWatchlist,
        channels,
        dispatches,
        clicks,
        commissions,
      ] = await Promise.all([
        db.dispatch.count({ where: { status: 'sent', sentAt: { gte: todayStart } } }),
        db.watchlistItem.count({ where: { active: true } }),
        db.channel.findMany({ select: { id: true, name: true } }),
        db.dispatch.findMany({
          where: { status: 'sent', sentAt: { gte: since } },
          select: {
            channelId: true,
            sentAt: true,
            offer: {
              select: {
                productId: true,
                product: {
                  select: {
                    id: true,
                    title: true,
                    platform: true,
                    imageUrl: true,
                  },
                },
              },
            },
          },
        }),
        db.click.findMany({
          where: { createdAt: { gte: since } },
          select: {
            createdAt: true,
            shortLink: {
              select: {
                channelId: true,
                offer: {
                  select: {
                    productId: true,
                    product: {
                      select: {
                        id: true,
                        title: true,
                        platform: true,
                        imageUrl: true,
                      },
                    },
                  },
                },
              },
            },
          },
        }),
        db.commission.findMany({
          where: { orderedAt: { gte: since } },
          select: {
            platform: true,
            amount: true,
            subId: true,
            orderedAt: true,
          },
        }),
      ]);

      // Inicializa série diária
      const seriesMap = new Map<
        string,
        { date: string; dispatches: number; clicks: number; commissions: number }
      >();
      for (let i = days - 1; i >= 0; i--) {
        const key = nowBr.minus({ days: i }).toFormat('yyyy-MM-dd');
        seriesMap.set(key, { date: key, dispatches: 0, clicks: 0, commissions: 0 });
      }

      const channelNameMap = new Map(channels.map((c) => [c.id, c.name]));
      const byChannelMap = new Map<
        string,
        { channelId: string; name: string; dispatches: number; clicks: number; commissions: number }
      >();
      const byPlatformMap = new Map<
        string,
        { platform: string; dispatches: number; clicks: number; commissions: number }
      >();
      const topProductsMap = new Map<
        string,
        {
          productId: string;
          title: string;
          platform: string;
          imageUrl: string | null;
          dispatches: number;
          clicks: number;
        }
      >();

      const getChannelRow = (channelId: string) => {
        let row = byChannelMap.get(channelId);
        if (!row) {
          row = {
            channelId,
            name: channelNameMap.get(channelId) ?? 'Canal removido',
            dispatches: 0,
            clicks: 0,
            commissions: 0,
          };
          byChannelMap.set(channelId, row);
        }
        return row;
      };

      const getPlatformRow = (platform: string) => {
        let row = byPlatformMap.get(platform);
        if (!row) {
          row = { platform, dispatches: 0, clicks: 0, commissions: 0 };
          byPlatformMap.set(platform, row);
        }
        return row;
      };

      const getProductRow = (prod: {
        id: string;
        title: string;
        platform: string;
        imageUrl: string | null;
      }) => {
        let row = topProductsMap.get(prod.id);
        if (!row) {
          row = {
            productId: prod.id,
            title: prod.title,
            platform: prod.platform,
            imageUrl: prod.imageUrl,
            dispatches: 0,
            clicks: 0,
          };
          topProductsMap.set(prod.id, row);
        }
        return row;
      };

      for (const d of dispatches) {
        if (d.sentAt) {
          const dayKey = DateTime.fromJSDate(d.sentAt)
            .setZone('America/Sao_Paulo')
            .toFormat('yyyy-MM-dd');
          const day = seriesMap.get(dayKey);
          if (day) day.dispatches += 1;
        }

        getChannelRow(d.channelId).dispatches += 1;
        getPlatformRow(d.offer.product.platform).dispatches += 1;
        getProductRow(d.offer.product).dispatches += 1;
      }

      for (const c of clicks) {
        const dayKey = DateTime.fromJSDate(c.createdAt)
          .setZone('America/Sao_Paulo')
          .toFormat('yyyy-MM-dd');
        const day = seriesMap.get(dayKey);
        if (day) day.clicks += 1;

        if (c.shortLink.channelId) {
          getChannelRow(c.shortLink.channelId).clicks += 1;
        }
        const prod = c.shortLink.offer?.product;
        if (prod) {
          getPlatformRow(prod.platform).clicks += 1;
          getProductRow(prod).clicks += 1;
        }
      }

      let totalCommissions = 0;
      for (const cm of commissions) {
        totalCommissions += cm.amount;
        const dayKey = DateTime.fromJSDate(cm.orderedAt)
          .setZone('America/Sao_Paulo')
          .toFormat('yyyy-MM-dd');
        const day = seriesMap.get(dayKey);
        if (day) day.commissions = Number((day.commissions + cm.amount).toFixed(2));

        getPlatformRow(cm.platform).commissions = Number(
          (getPlatformRow(cm.platform).commissions + cm.amount).toFixed(2),
        );

        const matchedChannelId = matchSubIdToChannel(cm.subId, channels);
        if (matchedChannelId) {
          getChannelRow(matchedChannelId).commissions = Number(
            (getChannelRow(matchedChannelId).commissions + cm.amount).toFixed(2),
          );
        }
      }

      const topProducts = Array.from(topProductsMap.values())
        .sort((a, b) => b.clicks - a.clicks || b.dispatches - a.dispatches)
        .slice(0, 10);

      return {
        days,
        kpis: {
          sentToday,
          totalDispatches: dispatches.length,
          totalClicks: clicks.length,
          totalCommissions: Number(totalCommissions.toFixed(2)),
          activeWatchlist,
        },
        dailySeries: Array.from(seriesMap.values()),
        byChannel: Array.from(byChannelMap.values()),
        byPlatform: Array.from(byPlatformMap.values()),
        topProducts,
      };
    },
  );

  r.get('/api/commissions', { preHandler: [requireAuth] }, async () => {
    return getDb().commission.findMany({
      orderBy: { orderedAt: 'desc' },
      take: 50,
    });
  });

  r.post('/api/commissions/sync', { preHandler: [requireAuth] }, async () => {
    await enqueueCommissionSync(7);
    return { ok: true, queued: true };
  });
}
