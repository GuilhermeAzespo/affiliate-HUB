import { WORKSPACE_PRESETS, WorkspaceSettingsSchema } from '@ahub/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { waManager } from '../../channels/whatsapp/manager.js';
import { parseWorkspaceSettings } from '../../domain/offers.js';
import { getDayStartInTimezone } from '../../domain/schedule.js';
import { getDb } from '../../lib/db.js';
import { requireAuth } from '../auth.js';

function slugifyWorkspace(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return base || `ws-${Date.now().toString(36)}`;
}

export async function registerWorkspaceRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get('/api/workspaces', { preHandler: [requireAuth] }, async () => {
    const db = getDb();
    const workspaces = await db.workspace.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        platforms: {
          select: { id: true, platform: true, enabled: true, lastCheckAt: true, lastError: true },
        },
        waSession: {
          select: { phone: true, warmup: true, dailySendCap: true },
        },
        _count: {
          select: {
            channels: true,
            searchRules: true,
          },
        },
      },
    });

    const enriched = await Promise.all(
      workspaces.map(async (ws) => {
        const settings = parseWorkspaceSettings(ws.settings);
        const dayStart = getDayStartInTimezone(new Date(), settings.timezone);
        const [pendingCount, approvedCount, sentToday] = await Promise.all([
          db.offer.count({ where: { workspaceId: ws.id, status: 'pending' } }),
          db.offer.count({ where: { workspaceId: ws.id, status: 'approved' } }),
          db.dispatch.count({
            where: {
              channel: { workspaceId: ws.id },
              status: 'sent',
              sentAt: { gte: dayStart },
            },
          }),
        ]);

        return {
          ...ws,
          settings,
          waStatus: waManager.getStatus(ws.id),
          pendingCount,
          approvedCount,
          sentToday,
        };
      }),
    );

    return enriched;
  });

  r.post(
    '/api/workspaces',
    {
      preHandler: [requireAuth],
      schema: {
        body: z.object({
          name: z.string().min(1).max(80),
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          preset: z.enum(['blank', 'tech', 'casa', 'natal']).optional(),
          copyPlatformsFromWorkspaceId: z.string().min(1).optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const presetId = req.body.preset ?? 'blank';
      const presetDef = WORKSPACE_PRESETS[presetId];

      let slug = slugifyWorkspace(req.body.name);
      const exists = await db.workspace.findUnique({ where: { slug } });
      if (exists) {
        slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
      }

      const initialSettings = WorkspaceSettingsSchema.parse({
        template: presetDef.template,
        ai: {
          enabled: false,
          tone: presetDef.aiTone,
        },
      });

      const workspace = await db.workspace.create({
        data: {
          name: req.body.name.trim(),
          slug,
          color: req.body.color ?? presetDef.defaultColor,
          settings: initialSettings,
        },
      });

      if (presetDef.rules.length > 0) {
        await db.searchRule.createMany({
          data: presetDef.rules.map((rule) => ({
            workspaceId: workspace.id,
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

      if (req.body.copyPlatformsFromWorkspaceId) {
        const sourceAccounts = await db.platformAccount.findMany({
          where: { workspaceId: req.body.copyPlatformsFromWorkspaceId },
        });
        if (sourceAccounts.length > 0) {
          await db.platformAccount.createMany({
            data: sourceAccounts.map((acc) => ({
              workspaceId: workspace.id,
              platform: acc.platform,
              enabled: acc.enabled,
              config: (acc.config ?? {}) as never,
              credentialsEnc: acc.credentialsEnc,
            })),
          });
        }
      }

      return reply.code(201).send(workspace);
    },
  );

  r.get(
    '/api/workspaces/:id',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req, reply) => {
      const db = getDb();
      const ws = await db.workspace.findUnique({
        where: { id: req.params.id },
        include: { waSession: true },
      });
      if (!ws) return reply.code(404).send({ error: 'Workspace não encontrado' });

      return {
        ...ws,
        settings: parseWorkspaceSettings(ws.settings),
        waStatus: waManager.getStatus(ws.id),
      };
    },
  );

  r.patch(
    '/api/workspaces/:id',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({
          name: z.string().min(1).max(80).optional(),
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          settings: z.record(z.string(), z.unknown()).optional(),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const existing = await db.workspace.findUnique({ where: { id: req.params.id } });
      if (!existing) return reply.code(404).send({ error: 'Workspace não encontrado' });

      let nextSettings = parseWorkspaceSettings(existing.settings);
      if (req.body.settings) {
        nextSettings = WorkspaceSettingsSchema.parse({
          ...nextSettings,
          ...req.body.settings,
          quietHours: {
            ...nextSettings.quietHours,
            ...((req.body.settings.quietHours as Record<string, unknown> | undefined) ?? {}),
          },
          disclosure: {
            ...nextSettings.disclosure,
            ...((req.body.settings.disclosure as Record<string, unknown> | undefined) ?? {}),
          },
          ai: {
            ...nextSettings.ai,
            ...((req.body.settings.ai as Record<string, unknown> | undefined) ?? {}),
          },
        });
      }

      const trimmedName = req.body.name?.trim();
      let nextSlug: string | undefined;
      if (trimmedName && trimmedName !== existing.name) {
        nextSlug = slugifyWorkspace(trimmedName);
        const slugConflict = await db.workspace.findUnique({ where: { slug: nextSlug } });
        if (slugConflict && slugConflict.id !== existing.id) {
          nextSlug = `${nextSlug}-${Date.now().toString(36).slice(-4)}`;
        }
      }

      const updated = await db.workspace.update({
        where: { id: req.params.id },
        data: {
          ...(trimmedName ? { name: trimmedName } : {}),
          ...(nextSlug ? { slug: nextSlug } : {}),
          ...(req.body.color ? { color: req.body.color } : {}),
          ...(req.body.settings ? { settings: nextSettings } : {}),
        },
      });

      if (req.body.settings && nextSettings.autoApproveAll) {
        await db.offer.updateMany({
          where: { workspaceId: req.params.id, status: 'pending', price: { gt: 0 } },
          data: { status: 'approved' },
        });
      }

      return {
        ...updated,
        settings: nextSettings,
      };
    },
  );

  r.delete(
    '/api/workspaces/:id',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req, reply) => {
      const db = getDb();
      await waManager.disconnect(req.params.id).catch(() => {});
      await db.workspace.delete({ where: { id: req.params.id } }).catch(() => null);
      return reply.send({ ok: true });
    },
  );
}
