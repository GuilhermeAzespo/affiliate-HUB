import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import QRCode from 'qrcode';
import { z } from 'zod';
import { waManager } from '../../channels/whatsapp/manager.js';
import { getDb } from '../../lib/db.js';
import { requireAuth } from '../auth.js';

export async function registerWhatsappRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/workspaces/:id/wa/status',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      const workspaceId = req.params.id;
      const status = waManager.getStatus(workspaceId);
      const rawQr = waManager.getQr(workspaceId);
      const qrDataUrl = rawQr ? await QRCode.toDataURL(rawQr) : null;
      const session = await getDb().waSession.findUnique({ where: { workspaceId } });

      return {
        status,
        qr: rawQr,
        qrDataUrl,
        phone: session?.phone ?? null,
        dailySendCap: session?.dailySendCap ?? 300,
        warmup: session?.warmup ?? false,
        lastConnectedAt: session?.lastConnectedAt ?? null,
      };
    },
  );

  r.post(
    '/api/workspaces/:id/wa/connect',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      return waManager.connect(req.params.id);
    },
  );

  r.post(
    '/api/workspaces/:id/wa/disconnect',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req) => {
      await waManager.disconnect(req.params.id);
      return { ok: true };
    },
  );

  r.patch(
    '/api/workspaces/:id/wa/settings',
    {
      preHandler: [requireAuth],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: z.object({
          dailySendCap: z.number().int().min(10).max(1000).optional(),
          warmup: z.boolean().optional(),
        }),
      },
    },
    async (req) => {
      const workspaceId = req.params.id;
      return getDb().waSession.upsert({
        where: { workspaceId },
        create: {
          workspaceId,
          dailySendCap: req.body.dailySendCap ?? 300,
          warmup: req.body.warmup ?? false,
        },
        update: {
          ...(req.body.dailySendCap != null ? { dailySendCap: req.body.dailySendCap } : {}),
          ...(req.body.warmup != null ? { warmup: req.body.warmup } : {}),
        },
      });
    },
  );

  r.get(
    '/api/workspaces/:id/wa/groups',
    {
      preHandler: [requireAuth],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (req, reply) => {
      try {
        return await waManager.listGroups(req.params.id);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Erro ao listar grupos do WhatsApp',
        });
      }
    },
  );
}
