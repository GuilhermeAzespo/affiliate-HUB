import {
  ChannelFiltersSchema,
  ChannelScheduleSchema,
  ChannelTypeSchema,
} from '@ahub/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { telegramBotManager } from '../../channels/telegram/bot.js';
import { waManager } from '../../channels/whatsapp/manager.js';
import { getDb } from '../../lib/db.js';
import { requireAuth } from '../auth.js';

export async function registerChannelRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/workspaces/:id/channels',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      const channels = await getDb().channel.findMany({
        where: { workspaceId: req.params.id },
        orderBy: { createdAt: 'asc' },
      });

      return channels.map((ch) => ({
        ...ch,
        schedule: ChannelScheduleSchema.parse(ch.schedule ?? {}),
        filters: ChannelFiltersSchema.parse(ch.filters ?? {}),
      }));
    },
  );

  r.post(
    '/api/workspaces/:id/channels',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({
          type: ChannelTypeSchema.default('whatsapp_group'),
          externalId: z.string().min(1),
          name: z.string().min(1).max(120),
          active: z.boolean().default(true),
          schedule: z.record(z.string(), z.unknown()).optional(),
          filters: z.record(z.string(), z.unknown()).optional(),
        }),
      },
    },
    async (req, reply) => {
      const schedule = ChannelScheduleSchema.parse(req.body.schedule ?? {});
      const filters = ChannelFiltersSchema.parse(req.body.filters ?? {});

      const channel = await getDb().channel.upsert({
        where: {
          workspaceId_type_externalId: {
            workspaceId: req.params.id,
            type: req.body.type,
            externalId: req.body.externalId,
          },
        },
        create: {
          workspaceId: req.params.id,
          type: req.body.type,
          externalId: req.body.externalId,
          name: req.body.name.trim(),
          active: req.body.active,
          schedule: schedule as never,
          filters: filters as never,
        },
        update: {
          name: req.body.name.trim(),
          active: req.body.active,
          schedule: schedule as never,
          filters: filters as never,
        },
      });

      return reply.code(201).send(channel);
    },
  );

  r.patch(
    '/api/workspaces/:id/channels/:cid',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1), cid: z.string().min(1) }),
        body: z.object({
          name: z.string().min(1).max(120).optional(),
          active: z.boolean().optional(),
          schedule: z.record(z.string(), z.unknown()).optional(),
          filters: z.record(z.string(), z.unknown()).optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.channel.findFirst({
        where: { id: req.params.cid, workspaceId: req.params.id },
      });
      if (!existing) return reply.code(404).send({ error: 'Canal não encontrado' });

      const nextSchedule = req.body.schedule
        ? ChannelScheduleSchema.parse({
            ...ChannelScheduleSchema.parse(existing.schedule ?? {}),
            ...req.body.schedule,
          })
        : undefined;
      const nextFilters = req.body.filters
        ? ChannelFiltersSchema.parse({
            ...ChannelFiltersSchema.parse(existing.filters ?? {}),
            ...req.body.filters,
          })
        : undefined;

      return db.channel.update({
        where: { id: existing.id },
        data: {
          ...(req.body.name ? { name: req.body.name.trim() } : {}),
          ...(req.body.active != null ? { active: req.body.active } : {}),
          ...(nextSchedule ? { schedule: nextSchedule as never } : {}),
          ...(nextFilters ? { filters: nextFilters as never } : {}),
        },
      });
    },
  );

  r.delete(
    '/api/workspaces/:id/channels/:cid',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1), cid: z.string().min(1) }) },
    },
    async (req) => {
      await getDb().channel.deleteMany({
        where: { id: req.params.cid, workspaceId: req.params.id },
      });
      return { ok: true };
    },
  );

  r.post(
    '/api/workspaces/:id/channels/:cid/test',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1), cid: z.string().min(1) }) },
    },
    async (req, reply) => {
      const db = getDb();
      const channel = await db.channel.findFirst({
        where: { id: req.params.cid, workspaceId: req.params.id },
      });
      if (!channel) return reply.code(404).send({ error: 'Canal não encontrado' });

      try {
        if (channel.type === 'whatsapp_group') {
          await waManager.sendDirect(req.params.id, channel.externalId, {
            text: `✅ Teste de conexão do *Afiliado HUB v2* para o canal *${channel.name}*.`,
          });
          return { ok: true };
        }
        if (channel.type === 'telegram_chat') {
          await telegramBotManager.send(channel.externalId, {
            text: `✅ Teste de conexão do *Afiliado HUB v2* para o canal *${channel.name}*.`,
          });
          return { ok: true };
        }
        return reply.code(400).send({ error: `Tipo de canal não suportado: ${channel.type}` });
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Falha ao enviar teste',
        });
      }
    },
  );
}
