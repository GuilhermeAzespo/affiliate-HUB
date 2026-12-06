import { describe, expect, it } from 'vitest';
import { whatsappToTelegramHtml } from '../src/channels/telegram/format.js';

describe('whatsappToTelegramHtml', () => {
  it('converte negrito, tachado e itálico escapando HTML e preservando URLs intactas', () => {
    const input = [
      '🔥 *Notebook Gamer <RTX>*',
      '~De R$ 5.000,00~',
      '💰 *Por R$ 3.999,00* _imperdível_',
      '👉 https://www.mercadolivre.com.br/p/MLB123?matt_word=minha_tag&sub_id=grupo_1&utm_a=~x',
    ].join('\n');

    const html = whatsappToTelegramHtml(input);
    expect(html).toContain('<b>Notebook Gamer &lt;RTX&gt;</b>');
    expect(html).toContain('<s>De R$ 5.000,00</s>');
    expect(html).toContain('<i>imperdível</i>');
    expect(html).toContain(
      'https://www.mercadolivre.com.br/p/MLB123?matt_word=minha_tag&amp;sub_id=grupo_1&amp;utm_a=~x',
    );
    expect(html).not.toContain('<i>tag</i>');
    expect(html).not.toContain('<i>1</i>');
  });
});
