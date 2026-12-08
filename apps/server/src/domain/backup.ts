import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE_PRESETS, WorkspaceSettingsSchema, type Platform } from '@ahub/shared';
import type { PrismaClient } from '@prisma/client';
import { getEnv } from '../config/env.js';
import { logger } from '../lib/logger.js';

export interface ConfigSnapshot {
  version: 1;
  exportedAt: string;
  workspaces: Array<{
    id: string;
    name: string;
    slug: string;
    color: string;
    settings: unknown;
    platforms: Array<{
      platform: string;
      enabled: boolean;
      credentialsEnc: string | null;
      config: unknown;
    }>;
    searchRules: Array<{
      platform: string;
      name: string;
      keywords: string[];
      minDiscount: number | null;
      minPrice: number | null;
      maxPrice: number | null;
      minRating: number | null;
      minSales: number | null;
      minCommission: number | null;
      sort: string | null;
      intervalMinutes: number;
      priority?: number;
      enabled: boolean;
    }>;
    channels: Array<{
      type: string;
      externalId: string;
      name: string;
      active: boolean;
      schedule: unknown;
      filters: unknown;
    }>;
    sources: Array<{
      type: string;
      externalId: string;
      name: string;
      active: boolean;
      autoApprove: boolean;
      rewriteMode: string;
      filters: unknown;
    }>;
    waSession: {
      phone: string | null;
      status: string;
      dailySendCap: number;
      warmup: boolean;
    } | null;
  }>;
  appSettings: Array<{
    key: string;
    value: unknown;
  }>;
}

const BACKUP_FILENAME = 'ahub-config-backup.json';

function resolveDataDir(overrideDir?: string): string {
  return overrideDir ?? getEnv().DATA_DIR;
}

function getBackupFilePath(overrideDir?: string): string {
  return path.resolve(resolveDataDir(overrideDir), BACKUP_FILENAME);
}

export async function exportConfigSnapshot(db: PrismaClient): Promise<ConfigSnapshot> {
  const [workspaces, appSettings] = await Promise.all([
    db.workspace.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        platforms: true,
        searchRules: { orderBy: { createdAt: 'asc' } },
        channels: { orderBy: { createdAt: 'asc' } },
        sources: { orderBy: { createdAt: 'asc' } },
        waSession: true,
      },
    }),
    db.appSetting.findMany(),
  ]);

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    workspaces: workspaces.map((ws) => ({
      id: ws.id,
      name: ws.name,
      slug: ws.slug,
      color: ws.color,
      settings: ws.settings,
      platforms: ws.platforms.map((p) => ({
        platform: p.platform,
        enabled: p.enabled,
        credentialsEnc: p.credentialsEnc,
        config: p.config,
      })),
      searchRules: ws.searchRules.map((sr) => ({
        platform: sr.platform,
        name: sr.name,
        keywords: sr.keywords,
        minDiscount: sr.minDiscount,
        minPrice: sr.minPrice,
        maxPrice: sr.maxPrice,
        minRating: sr.minRating,
        minSales: sr.minSales,
        minCommission: sr.minCommission,
        sort: sr.sort,
        intervalMinutes: sr.intervalMinutes,
        priority: sr.priority,
        enabled: sr.enabled,
      })),
      channels: ws.channels.map((ch) => ({
        type: ch.type,
        externalId: ch.externalId,
        name: ch.name,
        active: ch.active,
        schedule: ch.schedule,
        filters: ch.filters,
      })),
      sources: ws.sources.map((src) => ({
        type: src.type,
        externalId: src.externalId,
        name: src.name,
        active: src.active,
        autoApprove: src.autoApprove,
        rewriteMode: src.rewriteMode,
        filters: src.filters,
      })),
      waSession: ws.waSession
        ? {
            phone: ws.waSession.phone,
            status: ws.waSession.status,
            dailySendCap: ws.waSession.dailySendCap,
            warmup: ws.waSession.warmup,
          }
        : null,
    })),
    appSettings: appSettings.map((s) => ({
      key: s.key,
      value: s.value,
    })),
  };
}

export async function saveConfigSnapshotToDisk(
  db: PrismaClient,
  opts: { allowEmpty?: boolean; dataDir?: string } = {},
): Promise<boolean> {
  const snapshot = await exportConfigSnapshot(db);
  const filePath = getBackupFilePath(opts.dataDir);
  const dir = path.dirname(filePath);

  if (snapshot.workspaces.length === 0 && !opts.allowEmpty) {
    if (fs.existsSync(filePath)) {
      try {
        const existing = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ConfigSnapshot>;
        if (Array.isArray(existing.workspaces) && existing.workspaces.length > 0) {
          logger.warn('[Backup] Recusando sobrescrever backup existente com snapshot vazio');
          return false;
        }
      } catch {
        // se corrompido, pode prosseguir
      }
    }
  }

  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
  return true;
}

let backupTimer: NodeJS.Timeout | null = null;
let pendingAllowEmpty = false;

export function scheduleConfigBackup(
  db: PrismaClient,
  opts: { allowEmpty?: boolean } = {},
): void {
  if (opts.allowEmpty) {
    pendingAllowEmpty = true;
  }
  if (backupTimer) {
    clearTimeout(backupTimer);
  }
  backupTimer = setTimeout(() => {
    const allowEmpty = pendingAllowEmpty;
    pendingAllowEmpty = false;
    backupTimer = null;
    void saveConfigSnapshotToDisk(db, { allowEmpty }).catch((err) => {
      logger.warn({ err }, '[Backup] Falha ao salvar snapshot automático no disco');
    });
  }, 1500);
}

export async function importConfigSnapshot(
  db: PrismaClient,
  raw: unknown,
  opts: { dataDir?: string } = {},
): Promise<{ workspacesRestored: number }> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup inválido: objeto JSON esperado');
  }
  const parsed = raw as Partial<ConfigSnapshot>;
  if (!Array.isArray(parsed.workspaces)) {
    throw new Error('Backup inválido: campo workspaces ausente');
  }

  if (Array.isArray(parsed.appSettings)) {
    for (const s of parsed.appSettings) {
      if (!s || typeof s.key !== 'string') continue;
      await db.appSetting.upsert({
        where: { key: s.key },
        create: { key: s.key, value: (s.value ?? {}) as never },
        update: { value: (s.value ?? {}) as never },
      });
    }
  }

  let workspacesRestored = 0;

  for (const ws of parsed.workspaces) {
    if (!ws || typeof ws.id !== 'string' || typeof ws.name !== 'string') continue;

    let safeSlug = typeof ws.slug === 'string' && ws.slug.trim() ? ws.slug.trim() : `ws-${ws.id.slice(-6)}`;
    const slugOwner = await db.workspace.findUnique({ where: { slug: safeSlug } });
    if (slugOwner && slugOwner.id !== ws.id) {
      safeSlug = `${safeSlug}-${Date.now().toString(36).slice(-4)}`;
    }

    await db.workspace.upsert({
      where: { id: ws.id },
      create: {
        id: ws.id,
        name: ws.name,
        slug: safeSlug,
        color: ws.color ?? '#7c3aed',
        settings: (ws.settings ?? WorkspaceSettingsSchema.parse({})) as never,
      },
      update: {
        name: ws.name,
        color: ws.color ?? '#7c3aed',
        settings: (ws.settings ?? WorkspaceSettingsSchema.parse({})) as never,
      },
    });

    if (Array.isArray(ws.platforms)) {
      for (const p of ws.platforms) {
        if (!p?.platform) continue;
        await db.platformAccount.upsert({
          where: {
            workspaceId_platform: { workspaceId: ws.id, platform: p.platform as Platform },
          },
          create: {
            workspaceId: ws.id,
            platform: p.platform as Platform,
            enabled: p.enabled ?? true,
            credentialsEnc: p.credentialsEnc ?? null,
            config: (p.config ?? {}) as never,
          },
          update: {
            enabled: p.enabled ?? true,
            credentialsEnc: p.credentialsEnc ?? null,
            config: (p.config ?? {}) as never,
          },
        });
      }
    }

    if (Array.isArray(ws.searchRules)) {
      const existingRules = await db.searchRule.findMany({
        where: { workspaceId: ws.id },
        select: { name: true },
      });
      const existingNames = new Set(existingRules.map((r) => r.name.trim().toLowerCase()));
      const newRules = ws.searchRules.filter(
        (r) => r?.name && !existingNames.has(r.name.trim().toLowerCase()),
      );
      if (newRules.length > 0) {
        await db.searchRule.createMany({
          data: newRules.map((r) => ({
            workspaceId: ws.id,
            platform: r.platform as Platform,
            name: r.name,
            keywords: Array.isArray(r.keywords) ? r.keywords : [],
            minDiscount: r.minDiscount ?? null,
            minPrice: r.minPrice ?? null,
            maxPrice: r.maxPrice ?? null,
            minRating: r.minRating ?? null,
            minSales: r.minSales ?? null,
            minCommission: r.minCommission ?? null,
            sort: r.sort ?? null,
            intervalMinutes: r.intervalMinutes ?? 180,
            priority: r.priority ?? 0,
            enabled: r.enabled ?? true,
          })),
        });
      }
    }

    if (Array.isArray(ws.channels)) {
      for (const ch of ws.channels) {
        if (!ch?.type || !ch?.externalId) continue;
        await db.channel.upsert({
          where: {
            workspaceId_type_externalId: {
              workspaceId: ws.id,
              type: ch.type as 'whatsapp_group' | 'telegram_chat',
              externalId: ch.externalId,
            },
          },
          create: {
            workspaceId: ws.id,
            type: ch.type as 'whatsapp_group' | 'telegram_chat',
            externalId: ch.externalId,
            name: ch.name ?? ch.externalId,
            active: ch.active ?? true,
            schedule: (ch.schedule ?? {}) as never,
            filters: (ch.filters ?? {}) as never,
          },
          update: {
            name: ch.name ?? ch.externalId,
            active: ch.active ?? true,
            schedule: (ch.schedule ?? {}) as never,
            filters: (ch.filters ?? {}) as never,
          },
        });
      }
    }

    if (Array.isArray(ws.sources)) {
      for (const src of ws.sources) {
        if (!src?.type || !src?.externalId) continue;
        await db.source.upsert({
          where: {
            workspaceId_type_externalId: {
              workspaceId: ws.id,
              type: src.type as 'whatsapp_group' | 'telegram_channel',
              externalId: src.externalId,
            },
          },
          create: {
            workspaceId: ws.id,
            type: src.type as 'whatsapp_group' | 'telegram_channel',
            externalId: src.externalId,
            name: src.name ?? src.externalId,
            active: src.active ?? true,
            autoApprove: src.autoApprove ?? false,
            rewriteMode: src.rewriteMode ?? 'keep_text',
            filters: (src.filters ?? {}) as never,
          },
          update: {
            name: src.name ?? src.externalId,
            active: src.active ?? true,
            autoApprove: src.autoApprove ?? false,
            rewriteMode: src.rewriteMode ?? 'keep_text',
            filters: (src.filters ?? {}) as never,
          },
        });
      }
    }

    if (ws.waSession) {
      await db.waSession.upsert({
        where: { workspaceId: ws.id },
        create: {
          workspaceId: ws.id,
          phone: ws.waSession.phone ?? null,
          status: ws.waSession.status ?? 'disconnected',
          dailySendCap: ws.waSession.dailySendCap ?? 300,
          warmup: ws.waSession.warmup ?? false,
        },
        update: {
          phone: ws.waSession.phone ?? null,
          dailySendCap: ws.waSession.dailySendCap ?? 300,
          warmup: ws.waSession.warmup ?? false,
        },
      });
    }

    workspacesRestored++;
  }

  await saveConfigSnapshotToDisk(db, { dataDir: opts.dataDir });
  return { workspacesRestored };
}

export async function restoreSnapshotIfDbEmpty(
  db: PrismaClient,
  opts: { dataDir?: string } = {},
): Promise<void> {
  const count = await db.workspace.count();
  if (count > 0) {
    await saveConfigSnapshotToDisk(db, { dataDir: opts.dataDir }).catch(() => {});
    return;
  }

  const filePath = getBackupFilePath(opts.dataDir);
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ConfigSnapshot>;
      if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
        const res = await importConfigSnapshot(db, parsed, { dataDir: opts.dataDir });
        logger.info(
          { workspacesRestored: res.workspacesRestored },
          '[Backup] Banco vazio detectado — workspaces restaurados automaticamente de ahub-config-backup.json',
        );
        return;
      }
    } catch (err) {
      logger.error({ err }, '[Backup] Falha ao restaurar backup de ahub-config-backup.json');
    }
  }

  // Fallback: recupera sessões órfãs do WhatsApp que sobreviveram em DATA_DIR/wa/<workspaceId>
  const waRoot = path.resolve(resolveDataDir(opts.dataDir), 'wa');
  if (!fs.existsSync(waRoot)) return;

  const entries = fs.readdirSync(waRoot, { withFileTypes: true });
  const orphanIds = entries
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(waRoot, d.name, 'creds.json')))
    .map((d) => d.name);

  if (orphanIds.length === 0) return;

  for (const [idx, orphanId] of orphanIds.entries()) {
    const presetDef = WORKSPACE_PRESETS.casa;
    const label =
      orphanIds.length === 1
        ? 'Casa & Decoração (Recuperado)'
        : `Workspace Recuperado ${idx + 1}`;
    const slug = `recuperado-${orphanId.slice(-6)}`;

    await db.workspace.create({
      data: {
        id: orphanId,
        name: label,
        slug,
        color: presetDef.defaultColor,
        settings: WorkspaceSettingsSchema.parse({
          template: presetDef.template,
          ai: { enabled: false, tone: presetDef.aiTone },
        }),
      },
    });

    await db.searchRule.createMany({
      data: presetDef.rules.map((rule) => ({
        workspaceId: orphanId,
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

    logger.warn(
      { workspaceId: orphanId, name: label },
      '[Backup] Sessão órfã do WhatsApp recuperada como workspace',
    );
  }

  await saveConfigSnapshotToDisk(db, { dataDir: opts.dataDir }).catch(() => {});
}
