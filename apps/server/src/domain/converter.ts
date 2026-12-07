import type { Offer, PrismaClient, Product } from '@prisma/client';
import { findAdapterForUrl } from '../platforms/registry.js';
import { extractPriceAndCouponFromText, extractUrlsWithSpans } from './mirror.js';
import { getPlatformAccountContext, ingestProduct, parseWorkspaceSettings } from './offers.js';
import { renderOfferTemplate } from './templates.js';

export interface ConvertUrlResult {
  product: Product;
  offer: Offer;
  affiliateUrl: string;
  preview: string;
}

export interface ConvertUrlOptions {
  subId?: string;
  coupon?: string | null;
  approve?: boolean;
  priority?: number;
  rawText?: string | null;
  titleHint?: string | null;
  priceHint?: number | null;
  originalPriceHint?: number | null;
  imageUrlHint?: string | null;
}

function extractTitleCandidateFromText(text: string): string | null {
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, ' ').trim();
  const lines = withoutUrls
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^olha o que eu encontrei[^.!?\n]*[.!?]?/i, '')
        .replace(/^(?:de|por|apenas|cupom|link|frete gr[aá]tis)\b.*$/i, '')
        .trim(),
    )
    .filter((l) => l.length >= 6 && !/^R\$\s*[\d.,]+$/i.test(l));
  return lines[0]?.slice(0, 200) ?? null;
}

export async function convertUrl(
  db: PrismaClient,
  workspaceId: string,
  rawInput: string,
  opts: ConvertUrlOptions = {},
): Promise<ConvertUrlResult> {
  const extractedUrl = extractUrlsWithSpans(rawInput)[0]?.clean ?? rawInput.trim();
  const match = await findAdapterForUrl(extractedUrl);
  if (!match) {
    throw new Error('URL não reconhecida ou loja ainda não suportada nesta versão');
  }

  const { adapter, resolvedUrl } = match;
  const ctx = await getPlatformAccountContext(db, workspaceId, adapter.id);

  let info = await adapter.resolveProduct(ctx, resolvedUrl);
  if (!info) {
    throw new Error(`Não foi possível obter os dados do produto em ${adapter.id}`);
  }

  const sourceText = opts.rawText ?? rawInput;
  const textExtracted = extractPriceAndCouponFromText(sourceText);
  const textTitle = extractTitleCandidateFromText(sourceText);

  const isPartialTitle =
    info.extra?.partial === true ||
    info.title === 'Produto Mercado Livre' ||
    info.title === 'gz';

  const resolvedTitle =
    opts.titleHint?.trim() ||
    (isPartialTitle ? textTitle : null) ||
    info.title;

  const resolvedPrice =
    opts.priceHint != null && opts.priceHint > 0
      ? opts.priceHint
      : info.price > 0
        ? info.price
        : textExtracted.price ?? 0;

  const resolvedOriginalPrice =
    opts.originalPriceHint != null && opts.originalPriceHint > resolvedPrice
      ? opts.originalPriceHint
      : info.originalPrice ?? null;

  const resolvedDiscount =
    resolvedOriginalPrice != null && resolvedPrice > 0 && resolvedOriginalPrice > resolvedPrice
      ? Math.round((1 - resolvedPrice / resolvedOriginalPrice) * 100)
      : info.platformDiscount ?? null;

  const resolvedImageUrl =
    opts.imageUrlHint !== undefined ? opts.imageUrlHint : info.imageUrl ?? null;

  info = {
    ...info,
    title: resolvedTitle,
    price: resolvedPrice,
    originalPrice: resolvedOriginalPrice,
    platformDiscount: resolvedDiscount,
    imageUrl: resolvedImageUrl,
  };

  const affiliateUrl = await adapter.buildAffiliateLink(ctx, info.canonicalUrl, {
    subId: opts.subId,
  });

  const { product, offer } = await ingestProduct(db, workspaceId, info, 'converter', {
    coupon: opts.coupon?.trim() || textExtracted.coupon || null,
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
