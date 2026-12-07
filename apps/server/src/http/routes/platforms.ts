import { PlatformSchema } from '@ahub/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getPlatformAccountContext } from '../../domain/offers.js';
import { decryptJson, encryptJson } from '../../lib/crypto.js';
import { getDb } from '../../lib/db.js';
import { extractAffiliateParams } from '../../platforms/mercadolivre/adapter.js';
import { getAdapter } from '../../platforms/registry.js';
import { requireAuth } from '../auth.js';

export async function registerPlatformRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/workspaces/:id/platforms',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      const db = getDb();
      const accounts = await db.platformAccount.findMany({
        where: { workspaceId: req.params.id },
        orderBy: { platform: 'asc' },
      });

      return accounts.map((acc) => ({
        id: acc.id,
        platform: acc.platform,
        enabled: acc.enabled,
        config: acc.config,
        hasCredentials: Boolean(acc.credentialsEnc),
        lastCheckAt: acc.lastCheckAt,
        lastError: acc.lastError,
        updatedAt: acc.updatedAt,
      }));
    },
  );

  r.put(
    '/api/workspaces/:id/platforms/:platform',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({
          id: z.string().min(1),
          platform: PlatformSchema,
        }),
        body: z.object({
          enabled: z.boolean().optional(),
          config: z.record(z.string(), z.unknown()).optional(),
          credentials: z.record(z.string(), z.unknown()).optional(),
        }),
      },
    },
    async (req) => {
      const db = getDb();
      const { id: workspaceId, platform } = req.params;

      const existing = await db.platformAccount.findUnique({
        where: { workspaceId_platform: { workspaceId, platform } },
      });

      const mergedConfig = {
        ...((existing?.config as Record<string, unknown>) ?? {}),
        ...(req.body.config ?? {}),
      };

      let existingCreds: Record<string, unknown> = {};
      if (existing?.credentialsEnc) {
        try {
          existingCreds = decryptJson(existing.credentialsEnc);
        } catch {
          existingCreds = {};
        }
      }

      const cleanedIncoming: Record<string, unknown> = {};
      if (req.body.credentials) {
        for (const [k, v] of Object.entries(req.body.credentials)) {
          if (v == null) continue;
          if (typeof v === 'string') {
            const trimmed = v.trim();
            if (trimmed !== '') cleanedIncoming[k] = trimmed;
          } else {
            cleanedIncoming[k] = v;
          }
        }
      }

      const hasNewCredentials = Object.keys(cleanedIncoming).length > 0;
      const hasNewConfig = Boolean(req.body.config && Object.keys(req.body.config).length > 0);

      const credentialsEnc = hasNewCredentials
        ? encryptJson({ ...existingCreds, ...cleanedIncoming })
        : existing?.credentialsEnc ?? null;

      const record = await db.platformAccount.upsert({
        where: { workspaceId_platform: { workspaceId, platform } },
        create: {
          workspaceId,
          platform,
          enabled: req.body.enabled ?? true,
          config: mergedConfig as never,
          credentialsEnc,
        },
        update: {
          enabled: req.body.enabled ?? existing?.enabled ?? true,
          config: mergedConfig as never,
          credentialsEnc,
          ...(hasNewCredentials || hasNewConfig ? { lastError: null } : {}),
        },
      });

      return {
        id: record.id,
        platform: record.platform,
        enabled: record.enabled,
        config: record.config,
        hasCredentials: Boolean(record.credentialsEnc),
      };
    },
  );

  r.post(
    '/api/workspaces/:id/platforms/:platform/test',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({
          id: z.string().min(1),
          platform: PlatformSchema,
        }),
      },
    },
    async (req, reply) => {
      const { id: workspaceId, platform } = req.params;
      const adapter = getAdapter(platform);
      if (!adapter) {
        return reply.code(400).send({ error: `Plataforma ${platform} ainda não implementada` });
      }

      const db = getDb();
      const ctx = await getPlatformAccountContext(db, workspaceId, platform);
      const result = await adapter.healthCheck(ctx);

      await db.platformAccount.updateMany({
        where: { workspaceId, platform },
        data: {
          lastCheckAt: new Date(),
          lastError: result.ok ? null : result.message,
        },
      });

      return result;
    },
  );

  r.post(
    '/api/workspaces/:id/platforms/mercadolivre/sample-link',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({
          sampleLink: z.string().url('Informe uma URL válida'),
        }),
      },
    },
    async (req, reply) => {
      const db = getDb();
      const workspaceId = req.params.id;

      try {
        const extracted = await extractAffiliateParams(req.body.sampleLink);
        const existing = await db.platformAccount.findUnique({
          where: { workspaceId_platform: { workspaceId, platform: 'mercadolivre' } },
        });

        const nextConfig = {
          ...((existing?.config as Record<string, unknown>) ?? {}),
          mattWord: extracted.mattWord,
          mattTool: extracted.mattTool,
          sampleLink: req.body.sampleLink,
        };

        await db.platformAccount.upsert({
          where: { workspaceId_platform: { workspaceId, platform: 'mercadolivre' } },
          create: {
            workspaceId,
            platform: 'mercadolivre',
            enabled: true,
            config: nextConfig,
            lastCheckAt: new Date(),
            lastError: null,
          },
          update: {
            enabled: true,
            config: nextConfig,
            lastCheckAt: new Date(),
            lastError: null,
          },
        });

        return extracted;
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Falha ao extrair parâmetros do link',
        });
      }
    },
  );

  r.post(
    '/api/workspaces/:id/platforms/copy-from',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({ sourceWorkspaceId: z.string().min(1) }),
      },
    },
    async (req, reply) => {
      const targetId = req.params.id;
      const { sourceWorkspaceId } = req.body;
      if (sourceWorkspaceId === targetId) {
        return reply.code(400).send({ error: 'Escolha outro workspace de origem' });
      }

      const db = getDb();
      const sourceAccounts = await db.platformAccount.findMany({
        where: { workspaceId: sourceWorkspaceId },
      });

      let copied = 0;
      for (const src of sourceAccounts) {
        const hasConfig =
          src.config != null &&
          typeof src.config === 'object' &&
          Object.keys(src.config as Record<string, unknown>).length > 0;
        if (!src.credentialsEnc && !hasConfig) continue;

        await db.platformAccount.upsert({
          where: {
            workspaceId_platform: { workspaceId: targetId, platform: src.platform },
          },
          create: {
            workspaceId: targetId,
            platform: src.platform,
            enabled: src.enabled,
            config: (src.config ?? {}) as never,
            credentialsEnc: src.credentialsEnc,
            lastError: null,
          },
          update: {
            enabled: src.enabled,
            config: (src.config ?? {}) as never,
            credentialsEnc: src.credentialsEnc,
            lastError: null,
          },
        });
        copied++;
      }

      return { ok: true, copied };
    },
  );
}
