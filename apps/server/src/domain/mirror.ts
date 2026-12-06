import type { Platform, SourceFilters, WorkspaceSettings } from '@ahub/shared';

export interface UrlSpan {
  raw: string;
  clean: string;
  start: number;
  end: number;
}

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

export function extractUrlsWithSpans(text: string): UrlSpan[] {
  const spans: UrlSpan[] = [];
  let match: RegExpExecArray | null;
  URL_REGEX.lastIndex = 0;
  while ((match = URL_REGEX.exec(text)) !== null) {
    const raw = match[0];
    const clean = raw.replace(/[),.;!?]+$/, '');
    if (!clean) continue;
    spans.push({
      raw,
      clean,
      start: match.index,
      end: match.index + clean.length,
    });
  }
  return spans;
}

export function extractPriceAndCouponFromText(text: string): {
  price: number | null;
  coupon: string | null;
} {
  const prices: number[] = [];
  const priceRegex = /R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi;
  let pm: RegExpExecArray | null;
  while ((pm = priceRegex.exec(text)) !== null) {
    const rawNum = pm[1];
    if (!rawNum) continue;
    let normalized = rawNum;
    if (normalized.includes(',')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, '');
    }
    const parsed = parseFloat(normalized);
    if (Number.isFinite(parsed) && parsed > 0) {
      prices.push(parsed);
    }
  }

  const price = prices.length > 0 ? Math.min(...prices) : null;

  const couponMatch = text.match(
    /(?:cupom|c[oó]digo|use o cupom)\s*[:*\-]?\s*\*?\s*([A-Z0-9]{4,20})\*?/i,
  );
  const coupon = couponMatch?.[1] ? couponMatch[1].toUpperCase() : null;

  return { price, coupon };
}

export function matchesSourceFilters(
  input: { text: string; productTitle?: string; platform?: Platform },
  filters: SourceFilters,
): boolean {
  if (filters.platforms.length > 0 && input.platform && !filters.platforms.includes(input.platform)) {
    return false;
  }

  const haystack = `${input.text} ${input.productTitle ?? ''}`.toLowerCase();

  if (filters.includeKeywords.length > 0) {
    const matchesAny = filters.includeKeywords.some((kw) => {
      const clean = kw.trim().toLowerCase();
      return clean.length > 0 && haystack.includes(clean);
    });
    if (!matchesAny) return false;
  }

  if (filters.excludeKeywords.length > 0) {
    const matchesExcluded = filters.excludeKeywords.some((kw) => {
      const clean = kw.trim().toLowerCase();
      return clean.length > 0 && haystack.includes(clean);
    });
    if (matchesExcluded) return false;
  }

  return true;
}

export interface RewriteMirroredTextInput {
  text: string;
  productSpan: { start: number; end: number };
  otherSpans: Array<{ start: number; end: number }>;
  unsupportedPolicy: SourceFilters['unsupportedLinks'];
}

export function rewriteMirroredText(input: RewriteMirroredTextInput): string | null {
  const { text, productSpan, otherSpans, unsupportedPolicy } = input;

  if (otherSpans.length > 0 && unsupportedPolicy === 'drop_message') {
    return null;
  }

  const replacements: Array<{ start: number; end: number; value: string }> = [
    { start: productSpan.start, end: productSpan.end, value: '{link}' },
    ...(unsupportedPolicy === 'remove_link'
      ? otherSpans.map((s) => ({ start: s.start, end: s.end, value: '' }))
      : []),
  ].sort((a, b) => a.start - b.start);

  let cursor = 0;
  let out = '';
  for (const rep of replacements) {
    if (rep.start < cursor) continue;
    out += text.slice(cursor, rep.start) + rep.value;
    cursor = rep.end;
  }
  out += text.slice(cursor);

  // Limpa linhas que ficaram só com pontuação/rótulos vazios de convite após remoção de links extras
  const cleanedLines = out
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      if (/^[:\-–—•👉🔗]+$/.test(trimmed)) return false;
      if (
        unsupportedPolicy === 'remove_link' &&
        /^(?:entre no grupo|grupo vip|canal|comunidade|link do grupo)\s*[:\-–—]?$/i.test(trimmed)
      ) {
        return false;
      }
      return true;
    });

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function renderMirroredKeepText(
  sourceTextWithPlaceholder: string,
  affiliateUrl: string,
  platform: Platform,
  disclosure: WorkspaceSettings['disclosure'],
): string {
  let result = sourceTextWithPlaceholder.replace(/\{link\}/g, affiliateUrl).trim();

  const hasPubli = /#publi\b/i.test(result);
  if (platform === 'mercadolivre') {
    const tag = disclosure.text.trim() || '#publi';
    if (!hasPubli && !result.toLowerCase().includes(tag.toLowerCase())) {
      result = `${result}\n\n${tag}`;
    }
  } else if (disclosure.enabled && disclosure.text.trim()) {
    const tag = disclosure.text.trim();
    if (!result.toLowerCase().includes(tag.toLowerCase())) {
      result = `${result}\n\n${tag}`;
    }
  }

  return result;
}
