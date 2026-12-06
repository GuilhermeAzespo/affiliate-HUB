import type { Offer, PrismaClient, Product } from '@prisma/client';
import { findAdapterForUrl } from '../platforms/registry.js';
import { getPlatformAccountContext, ingestProduct, parseWorkspaceSettings } from './offers.js';
import { renderOfferTemplate } from './templates.js';

export interface ConvertUrlResult {
  product: Product;
  offer: Offer;
  affiliateUrl: string;
  preview: string;
}

export async function convertUrl(
  db: PrismaClient,
  workspaceId: string,
  rawUrl: string,
  opts: { subId?: string; coupon?: string | null; approve?: boolean; priority?: number } = {},
): Promise<ConvertUrlResult> {
  const match = await findAdapterForUrl(rawUrl);
  if (!match) {
    throw new Error('URL não reconhecida ou loja ainda não suportada nesta versão');
  }

  const { adapter, resolvedUrl } = match;
  const ctx = await getPlatformAccountContext(db, workspaceId, adapter.id);

  const info = await adapter.resolveProduct(ctx, resolvedUrl);
  if (!info) {
    throw new Error(`Não foi possível obter os dados do produto em ${adapter.id}`);
  }

  const affiliateUrl = await adapter.buildAffiliateLink(ctx, info.canonicalUrl, {
    subId: opts.subId,
  });

  const { product, offer } = await ingestProduct(db, workspaceId, info, 'converter', {
    coupon: opts.coupon,
    forceStatus: opts.approve ? 'approved' : undefined,
    priority: opts.priority,
  });

  const workspace = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  const settings = parseWorkspaceSettings(workspace.settings);

  const preview = renderOfferTemplate(
    {
      platform: adapter.id,
      title: product.title,
      price: offer.price,
      originalPrice: offer.originalPrice,
      discount: offer.realDiscount ?? offer.platformDiscount,
      coupon: offer.coupon,
      affiliateUrl,
      dealFlags: offer.dealFlags,
      isPix: info.extra?.pix === true,
      aiCopy: offer.copy,
    },
    settings,
  );

  return {
    product,
    offer,
    affiliateUrl,
    preview,
  };
}
