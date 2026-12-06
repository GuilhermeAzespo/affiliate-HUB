import type { PrismaClient, Product } from '@prisma/client';
import type { ProductInfo } from '../platforms/types.js';
import type { PriceHistorySummary } from './deals.js';

export async function upsertProductAndSnapshot(
  db: PrismaClient,
  info: ProductInfo,
  snapshotSource: string,
): Promise<Product> {
  const now = new Date();
  const existing = await db.product.findUnique({
    where: {
      platform_externalId: {
        platform: info.platform,
        externalId: info.externalId,
      },
    },
  });

  const product = existing
    ? await db.product.update({
        where: { id: existing.id },
        data: {
          title: info.title || existing.title,
          imageUrl: info.imageUrl ?? existing.imageUrl,
          canonicalUrl: info.canonicalUrl || existing.canonicalUrl,
          category: info.category ?? existing.category,
          rating: info.rating ?? existing.rating,
          sales: info.sales ?? existing.sales,
          lastPrice: info.price > 0 ? info.price : existing.lastPrice,
          lastSeenAt: now,
        },
      })
    : await db.product.create({
        data: {
          platform: info.platform,
          externalId: info.externalId,
          title: info.title,
          imageUrl: info.imageUrl ?? null,
          canonicalUrl: info.canonicalUrl,
          category: info.category ?? null,
          rating: info.rating ?? null,
          sales: info.sales ?? null,
          lastPrice: info.price > 0 ? info.price : null,
          lastSeenAt: now,
        },
      });

  if (info.price > 0) {
    await db.priceSnapshot.create({
      data: {
        productId: product.id,
        price: info.price,
        originalPrice: info.originalPrice ?? null,
        source: snapshotSource,
        capturedAt: now,
      },
    });
  }

  return product;
}

export async function getProductHistory(
  db: PrismaClient,
  productId: string,
  days = 30,
): Promise<PriceHistorySummary> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const snapshots = await db.priceSnapshot.findMany({
    where: {
      productId,
      capturedAt: { gte: since },
      price: { gt: 0 },
    },
    select: { price: true },
    orderBy: { price: 'asc' },
  });

  if (snapshots.length === 0) {
    return { min: 0, median: 0, max: 0, count: 0 };
  }

  const prices = snapshots.map((s) => s.price);
  const min = prices[0]!;
  const max = prices[prices.length - 1]!;
  const mid = Math.floor(prices.length / 2);
  const median =
    prices.length % 2 === 0
      ? Number(((prices[mid - 1]! + prices[mid]!) / 2).toFixed(2))
      : prices[mid]!;

  return {
    min,
    median,
    max,
    count: prices.length,
  };
}
