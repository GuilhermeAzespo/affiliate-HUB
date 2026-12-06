import { DEFAULT_OFFER_TEMPLATE, type Platform, type WorkspaceSettings } from './schemas.js';

export const PLATFORM_NAMES: Record<Platform, string> = {
  mercadolivre: 'Mercado Livre',
  shopee: 'Shopee',
  kabum: 'KaBuM!',
  amazon: 'Amazon',
  magalu: 'Magalu',
  aliexpress: 'AliExpress',
};

export const HOOKS = [
  'CUPOM = ECONOMIA EXTRA 💸',
  '🔥 OLHA ESSA OFERTA!',
  '💥 ACHADINHO IMPERDÍVEL!',
  '⚡ PROMOÇÃO RELÂMPAGO!',
  '🎯 PREÇO DE BLACK FRIDAY!',
  '🤑 ECONOMIZE AGORA!',
  '👀 VAI ACABAR LOGO!',
];

export function formatBrl(value: number): string {
  return Number(value).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function buildOfferBadge(flags: string[], isPix = false): string {
  const parts: string[] = [];
  if (flags.includes('menor_preco_30d')) {
    parts.push('🔥 Menor preço dos últimos 30 dias');
  }
  if (isPix) {
    parts.push('💳 no PIX');
  }
  return parts.join(' · ');
}

export interface RenderOfferInput {
  platform: Platform;
  title: string;
  price: number;
  originalPrice?: number | null;
  discount?: number | null;
  coupon?: string | null;
  affiliateUrl: string;
  dealFlags?: string[];
  isPix?: boolean;
  aiCopy?: string | null;
  hook?: string;
}

export function renderOfferTemplate(
  offer: RenderOfferInput,
  settings: Pick<WorkspaceSettings, 'template' | 'disclosure'>,
): string {
  const template = settings.template || DEFAULT_OFFER_TEMPLATE;
  const hook = offer.hook ?? HOOKS[Math.floor(Math.random() * HOOKS.length)]!;

  const hasValidOriginal =
    offer.originalPrice != null &&
    offer.price > 0 &&
    offer.originalPrice > offer.price;

  const effectiveDiscount =
    offer.discount != null && offer.discount > 0 ? offer.discount : null;

  // Mercado Livre exige divulgação (#publi) obrigatória independente da config do workspace
  const disclosureText =
    offer.platform === 'mercadolivre'
      ? (settings.disclosure.text.trim() || '#publi')
      : settings.disclosure.enabled
        ? settings.disclosure.text.trim()
        : '';

  const placeholders: Record<string, string> = {
    hook,
    titulo: offer.title.trim(),
    badge: buildOfferBadge(offer.dealFlags ?? [], offer.isPix),
    preco: offer.price > 0 ? formatBrl(offer.price) : '',
    preco_original: hasValidOriginal ? formatBrl(offer.originalPrice!) : '',
    desconto: effectiveDiscount != null ? `(${effectiveDiscount}% OFF)` : '',
    cupom: offer.coupon?.trim() ?? '',
    loja: PLATFORM_NAMES[offer.platform] ?? offer.platform,
    link: offer.affiliateUrl,
    disclosure: disclosureText,
    ai_copy: offer.aiCopy?.trim() ?? '',
  };

  const placeholderRegex = /\{([a-z_]+)\}/g;

  const renderedLines: string[] = [];
  for (const line of template.split(/\r?\n/)) {
    const keysInLine: string[] = [];
    let match: RegExpExecArray | null;
    placeholderRegex.lastIndex = 0;
    while ((match = placeholderRegex.exec(line)) !== null) {
      if (match[1] && Object.prototype.hasOwnProperty.call(placeholders, match[1])) {
        keysInLine.push(match[1]);
      }
    }

    if (keysInLine.length > 0) {
      const hasAnyNonEmpty = keysInLine.some((k) => (placeholders[k] ?? '').length > 0);
      if (!hasAnyNonEmpty) {
        continue;
      }
    }

    const replaced = line
      .replace(placeholderRegex, (full, key: string) => {
        if (Object.prototype.hasOwnProperty.call(placeholders, key)) {
          return placeholders[key] ?? '';
        }
        return full;
      })
      .replace(/[ \t]+$/g, '')
      .replace(/ {2,}/g, ' ');

    renderedLines.push(replaced);
  }

  return renderedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
