import type { Platform, WorkspaceSettings } from '@ahub/shared';
import { GoogleGenAI } from '@google/genai';
import { getEnv } from '../config/env.js';
import { getLimiter } from '../lib/limiters.js';
import { logger } from '../lib/logger.js';

export interface AiCopyInput {
  title: string;
  category?: string | null;
  platform: Platform;
  tone: WorkspaceSettings['ai']['tone'];
}

export interface AiCopyOutput {
  hook: string;
  copy: string;
}

const TONE_DESCRIPTIONS: Record<WorkspaceSettings['ai']['tone'], string> = {
  animado: 'entusiasmado, estilo achadinhos de WhatsApp, envolvente mas sem exageros',
  direto: 'direto ao ponto, claro e objetivo',
  tecnico: 'focado em especificações, uso prático e qualidade técnica',
  economico: 'focado em custo-benefício e utilidade no dia a dia',
};

function stripForbiddenTokens(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/R\$\s*\d[\d.,]*/gi, '')
    .replace(/\b\d+(?:[.,]\d+)?\s*%(?:\s*OFF)?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function sanitizeAiResult(rawText: string): AiCopyOutput | null {
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed: { hook?: unknown; copy?: unknown };
  try {
    parsed = JSON.parse(cleaned) as { hook?: unknown; copy?: unknown };
  } catch {
    return null;
  }

  const rawHook = typeof parsed.hook === 'string' ? parsed.hook : '';
  const rawCopy = typeof parsed.copy === 'string' ? parsed.copy : '';

  const hook = stripForbiddenTokens(rawHook).replace(/[\r\n]+/g, ' ').slice(0, 60).trim();
  const copy = stripForbiddenTokens(rawCopy).replace(/[\r\n]+/g, ' ').slice(0, 180).trim();

  if (!copy) return null;

  return {
    hook: hook || '🔥 ACHADINHO DO DIA!',
    copy,
  };
}

export async function generateOfferAiCopy(
  input: AiCopyInput,
  opts: { apiKey?: string; model?: string; skipRateLimit?: boolean } = {},
): Promise<AiCopyOutput | null> {
  const apiKey = opts.apiKey ?? (() => {
    try {
      return getEnv().GEMINI_API_KEY;
    } catch {
      return process.env.GEMINI_API_KEY;
    }
  })();

  if (!apiKey) return null;

  const model = opts.model ?? (() => {
    try {
      return getEnv().GEMINI_MODEL;
    } catch {
      return process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    }
  })();

  const prompt = [
    'Você é um redator brasileiro de ofertas de e-commerce para grupos de WhatsApp e Telegram.',
    `Tom: ${TONE_DESCRIPTIONS[input.tone] ?? TONE_DESCRIPTIONS.animado}.`,
    `Produto: ${input.title}`,
    input.category ? `Categoria: ${input.category}` : '',
    `Loja: ${input.platform}`,
    '',
    'Responda APENAS com um JSON válido no formato {"hook": "...", "copy": "..."}:',
    '- "hook": 1 linha curta chamativa (máximo 60 caracteres, com 1 ou 2 emojis).',
    '- "copy": 1 ou 2 frases curtas (máximo 180 caracteres) destacando utilidade ou benefício real pelo título/categoria.',
    '- PROIBIDO mencionar preços, valores em R$, porcentagens, descontos, cupons, frete grátis, parcelamento, estoque ou links.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const ai = new GoogleGenAI({ apiKey });
    const exec = () =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.7,
        },
      });

    const response = opts.skipRateLimit
      ? await exec()
      : await getLimiter('gemini').schedule(exec);

    const text = response.text ?? '';
    if (!text) return null;
    return sanitizeAiResult(text);
  } catch (err) {
    logger.warn({ err, title: input.title }, '[AI] Falha ao gerar copy com Gemini — usando template padrão');
    return null;
  }
}
