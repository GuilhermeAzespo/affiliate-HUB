import type { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';
import { decryptJson } from '../lib/crypto.js';
import { fetchWithTimeout, type FetchLike } from '../lib/http.js';
import { getLimiter } from '../lib/limiters.js';
import { logger } from '../lib/logger.js';
import { sanitizeShopeeSubId } from '../platforms/shopee/adapter.js';
import { shopeeGraphql } from '../platforms/shopee/client.js';

export interface ParsedCommission {
  platform: 'shopee' | 'kabum';
  externalId: string;
  amount: number;
  status: string;
  subId: string | null;
  orderedAt: Date;
  raw: Record<string, unknown>;
}

export function slugifyChannelName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

export function parseShopeeConversionNode(node: Record<string, unknown>): ParsedCommission | null {
  const externalId = String(node.conversionId ?? '').trim();
  if (!externalId) return null;

  const rawAmount = node.netCommission ?? node.totalCommission ?? 0;
  const amount = parseFloat(String(rawAmount));
  if (!Number.isFinite(amount)) return null;

  const status = String(node.conversionStatus ?? node.orderStatus ?? 'PENDING').trim();

  let subId: string | null = null;
  if (Array.isArray(node.subIds) && node.subIds[0]) {
    subId = String(node.subIds[0]).trim() || null;
  } else if (typeof node.utmContent === 'string' && node.utmContent.trim()) {
    subId = node.utmContent.trim().split('-')[0] || null;
  }

  const purchaseTimeSec = Number(node.purchaseTime ?? 0);
  const orderedAt =
    Number.isFinite(purchaseTimeSec) && purchaseTimeSec > 0
      ? new Date(purchaseTimeSec * 1000)
      : new Date();

  return {
    platform: 'shopee',
    externalId,
    amount,
    status,
    subId,
    orderedAt,
    raw: node,
  };
}

export function parseAwinTransaction(tx: Record<string, unknown>): ParsedCommission | null {
  const externalId = String(tx.id ?? '').trim();
  if (!externalId) return null;

  const commObj = tx.commissionAmount as { amount?: number | string } | undefined;
  const amount = parseFloat(String(commObj?.amount ?? 0));
  if (!Number.isFinite(amount)) return null;

  const status = String(tx.commissionStatus ?? tx.status ?? 'pending').trim();
  const clickRefs = tx.clickRefs as { clickRef?: string } | undefined;
  const subId = clickRefs?.clickRef ? String(clickRefs.clickRef).trim() : null;

  const dateRaw = tx.transactionDate ? String(tx.transactionDate) : '';
  const parsedDate = dateRaw ? new Date(dateRaw) : new Date();
  const orderedAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  return {
    platform: 'kabum',
    externalId,
    amount,
    status,
    subId,
    orderedAt,
    raw: tx,
  };
}

export function matchSubIdToChannel(
  subId: string | null | undefined,
  channels: Array<{ id: string; name: string }>,
): string | null {
  if (!subId?.trim()) return null;
  const cleanSub = subId.trim().toLowerCase();

  for (const ch of channels) {
    const slug = slugifyChannelName(ch.name);
    const shopeeSanitized = sanitizeShopeeSubId(slug).toLowerCase();
    const shortId = ch.id.slice(-8).toLowerCase();
    const shortIdSanitized = sanitizeShopeeSubId(shortId).toLowerCase();

    if (
      (slug && cleanSub === slug) ||
      (shopeeSanitized && cleanSub === shopeeSanitized) ||
      (shortId && cleanSub === shortId) ||
      (shortIdSanitized && cleanSub === shortIdSanitized)
    ) {
      return ch.id;
    }
  }

  return null;
}

async function upsertCommission(db: PrismaClient, item: ParsedCommission): Promise<void> {
  await db.commission.upsert({
    where: {
      platform_externalId: {
        platform: item.platform,
        externalId: item.externalId,
      },
    },
    create: {
      platform: item.platform,
      externalId: item.externalId,
      amount: item.amount,
      status: item.status,
      subId: item.subId,
      orderedAt: item.orderedAt,
      raw: item.raw as never,
    },
    update: {
      amount: item.amount,
      status: item.status,
      subId: item.subId,
      orderedAt: item.orderedAt,
      raw: item.raw as never,
    },
  });
}

export async function syncAllCommissions(
  db: PrismaClient,
  days = 7,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<{ shopeeImported: number; awinImported: number }> {
  const accounts = await db.platformAccount.findMany({
    where: {
      enabled: true,
      platform: { in: ['shopee', 'kabum'] },
    },
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = nowSec - days * 24 * 60 * 60;

  let shopeeImported = 0;
  let awinImported = 0;
  const seenShopeeApps = new Set<string>();
  const seenAwinPublishers = new Set<string>();

  for (const acc of accounts) {
    let creds: Record<string, unknown> = {};
    if (acc.credentialsEnc) {
      try {
        creds = decryptJson(acc.credentialsEnc);
      } catch {
        creds = {};
      }
    }
    const config = (acc.config as Record<string, unknown>) ?? {};

    if (acc.platform === 'shopee') {
      const appId = String(creds.appId ?? config.appId ?? '').trim();
      const secret = String(creds.secret ?? '').trim();
      if (!appId || !secret || seenShopeeApps.has(appId)) continue;
      seenShopeeApps.add(appId);

      try {
        const query = `
          query {
            conversionReport(
              purchaseTimeStart: ${startSec},
              purchaseTimeEnd: ${nowSec},
              limit: 50
            ) {
              nodes {
                conversionId
                purchaseTime
                conversionStatus
                totalCommission
                netCommission
                utmContent
              }
            }
          }
        `.replace(/\s+/g, ' ').trim();

        const data = await getLimiter('shopee').schedule(() =>
          shopeeGraphql<{ conversionReport?: { nodes?: Array<Record<string, unknown>> } }>(
            appId,
            secret,
            query,
            { fetchImpl: opts.fetchImpl },
          ),
        );

        const nodes = data.conversionReport?.nodes ?? [];
        for (const node of nodes) {
          const parsed = parseShopeeConversionNode(node);
          if (!parsed) continue;
          await upsertCommission(db, parsed);
          shopeeImported++;
        }
      } catch (err) {
        logger.warn({ err, appId }, '[Commissions] Erro ao importar conversionReport Shopee');
      }
    }

    if (acc.platform === 'kabum') {
      const publisherId = String(config.awinPublisherId ?? config.awinAffid ?? '').trim();
      const apiToken = String(creds.awinApiToken ?? creds.awinApiKey ?? '').trim();
      if (!publisherId || !apiToken || seenAwinPublishers.has(publisherId)) continue;
      seenAwinPublishers.add(publisherId);

      try {
        const endDt = DateTime.utc();
        const startDt = endDt.minus({ days: Math.min(days, 31) });
        const qs = new URLSearchParams({
          startDate: startDt.toFormat("yyyy-MM-dd'T'HH:mm:ss"),
          endDate: endDt.toFormat("yyyy-MM-dd'T'HH:mm:ss"),
          timezone: 'UTC',
        });

        const endpoint = `https://api.awin.com/publishers/${encodeURIComponent(publisherId)}/transactions/?${qs.toString()}`;
        const res = await getLimiter('awin').schedule(() =>
          fetchWithTimeout(endpoint, {
            fetchImpl: opts.fetchImpl,
            headers: {
              Authorization: `Bearer ${apiToken}`,
              Accept: 'application/json',
            },
          }),
        );

        if (!res.ok) {
          const text = await res.text();
          logger.warn({ status: res.status, text: text.slice(0, 200) }, '[Commissions] AWIN transactions falhou');
          continue;
        }

        const txs = (await res.json()) as Array<Record<string, unknown>>;
        if (!Array.isArray(txs)) continue;

        for (const tx of txs) {
          const parsed = parseAwinTransaction(tx);
          if (!parsed) continue;
          await upsertCommission(db, parsed);
          awinImported++;
        }
      } catch (err) {
        logger.warn({ err, publisherId }, '[Commissions] Erro ao importar transações AWIN');
      }
    }
  }

  return { shopeeImported, awinImported };
}
