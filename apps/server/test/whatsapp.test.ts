import { describe, expect, it } from 'vitest';
import { extractUrls, isAuthorizedOwnerDm } from '../src/channels/whatsapp/commands.js';
import { normalizeJidDigits } from '../src/channels/whatsapp/manager.js';

describe('WhatsApp commands & owner verification', () => {
  it('extrai URLs limpas de mensagens', () => {
    const urls = extractUrls(
      'Olha esse SSD: https://www.kabum.com.br/produto/512345/ssd! E esse: https://meli.la/2abcDEF.',
    );
    expect(urls).toEqual([
      'https://www.kabum.com.br/produto/512345/ssd',
      'https://meli.la/2abcDEF',
    ]);
  });

  it('normaliza JIDs PN e LID com sufixo de device', () => {
    expect(normalizeJidDigits('5511999999999:12@s.whatsapp.net')).toBe('5511999999999');
    expect(normalizeJidDigits('123456789012345@lid')).toBe('123456789012345');
  });

  it('permite DM de ownerNumbers (via PN ou remoteJidAlt) e self-chat, mas bloqueia grupos e terceiros', () => {
    const base = {
      botPnDigits: '5511988887777',
      botLidDigits: '99887766554433',
      ownerNumbers: ['5511911112222'],
    };

    // DM de owner com @lid e remoteJidAlt em PN
    expect(
      isAuthorizedOwnerDm({
        ...base,
        remoteJid: '111222333444@lid',
        remoteJidAlt: '5511911112222@s.whatsapp.net',
        fromMe: false,
      }),
    ).toBe(true);

    // Self-chat via LID
    expect(
      isAuthorizedOwnerDm({
        ...base,
        remoteJid: '99887766554433@lid',
        fromMe: true,
      }),
    ).toBe(true);

    // Mensagem fromMe enviada para outra pessoa não deve disparar comando
    expect(
      isAuthorizedOwnerDm({
        ...base,
        remoteJid: '5511900000000@s.whatsapp.net',
        fromMe: true,
      }),
    ).toBe(false);

    // Grupo nunca dispara comando de DM
    expect(
      isAuthorizedOwnerDm({
        ...base,
        remoteJid: '12036300000000@g.us',
        fromMe: true,
      }),
    ).toBe(false);
  });
});
