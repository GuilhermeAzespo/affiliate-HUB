import crypto from 'node:crypto';
import type { Platform } from '@ahub/shared';
import type { PrismaClient } from '@prisma/client';
import { getDefaultCache, type CacheStore } from '../lib/cache.js';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SHORT_CACHE_TTL = 7 * 24 * 60 * 60;

export function generateShortCode(length = 7): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += BASE62[bytes[i]! % BASE62.length];
  }
  return out;
}

function hashVisitorMeta(value: string | undefined, salt: string): string | null {
  if (!value) return null;
  return crypto
    .createHash('sha256')
    .update(`${salt}:${value}`)
    .digest('hex')
    .slice(0, 16);
}

export interface MaybeWrapShortLinkOptions {
  platform: Platform;
  targetUrl: string;
  offerId?: string;
  channelId?: string;
  useShortener: boolean;
  publicUrl?: string;
  cache?: CacheStore;
}

export async function maybeWrapShortLink(
  db: PrismaClient,
  opts: MaybeWrapShortLinkOptions,
): Promise<string> {
  // Regra inegociável: links do Mercado Livre NUNCA passam por encurtador externo/próprio
  if (opts.platform === 'mercadolivre') {
    return opts.targetUrl;
  }

  if (!opts.useShortener || !opts.publicUrl?.trim()) {
    return opts.targetUrl;
  }

  const basePublic = opts.publicUrl.trim().replace(/\/+$/, '');
  const cache = opts.cache ?? getDefaultCache();

  if (opts.offerId && opts.channelId) {
    const existing = await db.shortLink.findFirst({
      where: {
        offerId: opts.offerId,
        channelId: opts.channelId,
        targetUrl: opts.targetUrl,
      },
      select: { code: true },
    });
    if (existing) {
      await cache.set(`ahub:short:${existing.code}`, opts.targetUrl, SHORT_CACHE_TTL);
      return `${basePublic}/r/${existing.code}`;
    }
  }

  let code = generateShortCode(7);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await db.shortLink.create({
        data: {
          code,
          targetUrl: opts.targetUrl,
          offerId: opts.offerId ?? null,
          channelId: opts.channelId ?? null,
        },
      });
      await cache.set(`ahub:short:${code}`, opts.targetUrl, SHORT_CACHE_TTL);
      return `${basePublic}/r/${code}`;
    } catch {
      code = generateShortCode(7);
    }
  }

  return opts.targetUrl;
}

export async function resolveAndTrackClick(
  db: PrismaClient,
  code: string,
  meta: { ip?: string; userAgent?: string; cache?: CacheStore; salt?: string } = {},
): Promise<string | null> {
  const cache = meta.cache ?? getDefaultCache();
  const cacheKey = `ahub:short:${code}`;
  let targetUrl = await cache.get(cacheKey);

  if (!targetUrl) {
    const row = await db.shortLink.findUnique({
      where: { code },
      select: { targetUrl: true },
    });
    if (!row) return null;
    targetUrl = row.targetUrl;
    await cache.set(cacheKey, targetUrl, SHORT_CACHE_TTL).catch(() => {});
  }

  const salt = meta.salt ?? 'ahub';
  const ipHash = hashVisitorMeta(meta.ip, salt);
  const uaHash = hashVisitorMeta(meta.userAgent, salt);

  // Grava clique em background para não atrasar o redirect 302
  void Promise.all([
    db.shortLink.update({
      where: { code },
      data: { clicks: { increment: 1 } },
    }),
    db.click.create({
      data: {
        code,
        ipHash,
        uaHash,
      },
    }),
  ]).catch(() => {});

  return targetUrl;
}
