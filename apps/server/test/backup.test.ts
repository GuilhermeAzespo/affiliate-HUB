import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { afterEach, describe, expect, it } from 'vitest';
import { restoreSnapshotIfDbEmpty, saveConfigSnapshotToDisk } from '../src/domain/backup.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-backup-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('backup & orphan WA recovery', () => {
  it('recusa sobrescrever backup existente com snapshot vazio sem allowEmpty', async () => {
    const dir = makeTempDir();
    const backupFile = path.join(dir, 'ahub-config-backup.json');
    fs.writeFileSync(
      backupFile,
      JSON.stringify({
        version: 1,
        exportedAt: '2026-12-06T00:00:00Z',
        workspaces: [{ id: 'ws1', name: 'Casa' }],
        appSettings: [],
      }),
    );

    const mockDb = {
      workspace: { findMany: async () => [] },
      appSetting: { findMany: async () => [] },
    } as unknown as PrismaClient;

    const skipped = await saveConfigSnapshotToDisk(mockDb, { dataDir: dir, allowEmpty: false });
    expect(skipped).toBe(false);

    const stillThere = JSON.parse(fs.readFileSync(backupFile, 'utf8')) as {
      workspaces: Array<{ id: string }>;
    };
    expect(stillThere.workspaces).toHaveLength(1);

    const forced = await saveConfigSnapshotToDisk(mockDb, { dataDir: dir, allowEmpty: true });
    expect(forced).toBe(true);
    const wiped = JSON.parse(fs.readFileSync(backupFile, 'utf8')) as {
      workspaces: Array<{ id: string }>;
    };
    expect(wiped.workspaces).toHaveLength(0);
  });

  it('recupera sessão órfã de WhatsApp quando o banco está vazio e sem backup', async () => {
    const dir = makeTempDir();
    const waDir = path.join(dir, 'wa', 'cmxcg3m2z0001ms1r2jofwxm5');
    fs.mkdirSync(waDir, { recursive: true });
    fs.writeFileSync(path.join(waDir, 'creds.json'), '{}');

    const createdWorkspaces: Array<Record<string, unknown>> = [];
    let createdRulesCount = 0;

    const mockDb = {
      workspace: {
        count: async () => createdWorkspaces.length,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          createdWorkspaces.push(data);
          return data;
        },
        findMany: async () =>
          createdWorkspaces.map((w) => ({
            ...w,
            platforms: [],
            searchRules: [],
            channels: [],
            sources: [],
            waSession: null,
          })),
      },
      searchRule: {
        createMany: async ({ data }: { data: unknown[] }) => {
          createdRulesCount += data.length;
          return { count: data.length };
        },
      },
      appSetting: {
        findMany: async () => [],
      },
    } as unknown as PrismaClient;

    await restoreSnapshotIfDbEmpty(mockDb, { dataDir: dir });

    expect(createdWorkspaces).toHaveLength(1);
    expect(createdWorkspaces[0]?.id).toBe('cmxcg3m2z0001ms1r2jofwxm5');
    expect(createdRulesCount).toBeGreaterThanOrEqual(5);
    expect(fs.existsSync(path.join(dir, 'ahub-config-backup.json'))).toBe(true);
  });
});
