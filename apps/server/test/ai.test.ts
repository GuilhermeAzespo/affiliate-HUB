import { describe, expect, it } from 'vitest';
import { generateOfferAiCopy, sanitizeAiResult } from '../src/domain/ai.js';

describe('AI copy generator & sanitizer', () => {
  it('remove preços, percentuais e URLs inventadas e limpa markdown fences', () => {
    const raw = [
      '```json',
      JSON.stringify({
        hook: '🔥 OFERTA POR R$ 99,90 COM 50% OFF!',
        copy: 'Excelente SSD NVMe para turbinar seu notebook com 30% OFF por R$ 199,00 em https://exemplo.com/promo.',
      }),
      '```',
    ].join('\n');

    const result = sanitizeAiResult(raw);
    expect(result).not.toBeNull();
    expect(result!.hook).not.toContain('R$');
    expect(result!.hook).not.toContain('%');
    expect(result!.copy).not.toContain('R$');
    expect(result!.copy).not.toContain('%');
    expect(result!.copy).not.toContain('https://');
    expect(result!.copy).toContain('Excelente SSD NVMe');
  });

  it('retorna null quando JSON inválido ou sem apiKey', async () => {
    expect(sanitizeAiResult('texto inválido')).toBeNull();
    const res = await generateOfferAiCopy(
      {
        title: 'Mouse Gamer',
        platform: 'shopee',
        tone: 'animado',
      },
      { apiKey: '' },
    );
    expect(res).toBeNull();
  });
});
