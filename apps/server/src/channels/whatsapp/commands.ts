import type { WAMessage } from '@whiskeysockets/baileys';
import { DateTime } from 'luxon';
import { convertUrl } from '../../domain/converter.js';
import { parseWorkspaceSettings } from '../../domain/offers.js';
import { getDayStartInTimezone } from '../../domain/schedule.js';
import { getDb } from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { getRedis } from '../../lib/redis.js';
import { enqueueMirrorMessage } from '../../queues/mirror.js';
import { normalizeJidDigits, waManager } from './manager.js';

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

export function extractUrls(text: string): string[] {
  const matches = text.match(URL_REGEX);
  if (!matches) return [];
  return matches.map((u) => u.replace(/[),.;!?]+$/, ''));
}

export function unwrapWaMessage(message: WAMessage['message']): WAMessage['message'] {
  let cur = message;
  for (let i = 0; i < 5 && cur; i++) {
    const next =
      cur.ephemeralMessage?.message ??
      cur.viewOnceMessage?.message ??
      cur.viewOnceMessageV2?.message ??
      cur.viewOnceMessageV2Extension?.message ??
      cur.documentWithCaptionMessage?.message ??
      cur.editedMessage?.message?.protocolMessage?.editedMessage ??
      cur.editedMessage?.message;
    if (!next) break;
    cur = next;
  }
  return cur;
}

export function extractMessageText(msg: WAMessage): string {
  const m = unwrapWaMessage(msg.message);
  if (!m) return '';
  return (
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    ''
  ).trim();
}

export function extractMessagePreviewTitle(msg: WAMessage): string | null {
  const m = unwrapWaMessage(msg.message);
  return m?.extendedTextMessage?.title?.trim() || null;
}

export interface OwnerCheckInput {
  remoteJid?: string | null;
  remoteJidAlt?: string | null;
  fromMe?: boolean | null;
  botPnDigits: string | null;
  botLidDigits: string | null;
  ownerNumbers: string[];
}

export function isAuthorizedOwnerDm(input: OwnerCheckInput): boolean {
  const { remoteJid, remoteJidAlt, fromMe, botPnDigits, botLidDigits, ownerNumbers } = input;
  if (!remoteJid) return false;
  if (remoteJid.endsWith('@g.us') || remoteJid.endsWith('@broadcast') || remoteJid === 'status@broadcast') {
    return false;
  }

  const jidDigits = normalizeJidDigits(remoteJid);
  const altDigits = normalizeJidDigits(remoteJidAlt);

  // Self-chat: mensagem enviada pelo próprio número para si mesmo
  if (fromMe) {
    const isSelfPn = botPnDigits != null && (jidDigits === botPnDigits || altDigits === botPnDigits);
    const isSelfLid = botLidDigits != null && (jidDigits === botLidDigits || altDigits === botLidDigits);
    return isSelfPn || isSelfLid;
  }

  // DM vinda de um número cadastrado em ownerNumbers
  if (ownerNumbers.length === 0) return false;
  return ownerNumbers.some((owner) => {
    const clean = owner.replace(/\D/g, '');
    return clean.length > 0 && (jidDigits === clean || altDigits === clean);
  });
}

export async function handleIncomingWaMessage(
  workspaceId: string,
  msg: WAMessage,
): Promise<void> {
  const remoteJid = msg.key.remoteJid;
  if (!remoteJid) return;

  const previewTitle = extractMessagePreviewTitle(msg);

  // Grupos: apenas leitura para espelhamento (Sources) — nunca envia nada no grupo de origem
  if (remoteJid.endsWith('@g.us')) {
    if (msg.key.fromMe) return;
    const groupText = extractMessageText(msg);
    if (!groupText || !/https?:\/\//i.test(groupText)) return;

    const db = getDb();
    const isOutputChannel = await db.channel.findFirst({
      where: {
        workspaceId,
        type: 'whatsapp_group',
        externalId: remoteJid,
        active: true,
      },
      select: { id: true },
    });
    if (isOutputChannel) return;

    const source = await db.source.findUnique({
      where: {
        workspaceId_type_externalId: {
          workspaceId,
          type: 'whatsapp_group',
          externalId: remoteJid,
        },
      },
    });
    if (!source?.active) return;

    const msgId = msg.key.id || `${Date.now()}`;
    logger.info(
      { workspaceId, sourceId: source.id, sourceName: source.name, msgId },
      '[Mirror] Mensagem recebida do grupo WhatsApp',
    );
    await enqueueMirrorMessage({
      workspaceId,
      sourceId: source.id,
      messageId: msgId,
      text: groupText,
      previewTitle,
    });
    return;
  }

  const text = extractMessageText(msg);
  if (!text) return;

  const db = getDb();
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return;

  const settings = parseWorkspaceSettings(workspace.settings);
  const { pnDigits, lidDigits } = waManager.getBotIdentity(workspaceId);

  const allowed = isAuthorizedOwnerDm({
    remoteJid,
    remoteJidAlt: msg.key.remoteJidAlt,
    fromMe: msg.key.fromMe,
    botPnDigits: pnDigits,
    botLidDigits: lidDigits,
    ownerNumbers: settings.ownerNumbers,
  });

  if (!allowed) return;

  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const redis = getRedis();
  const lastConvKey = `ahub:wa:last_conv:${workspaceId}:${remoteJid}`;

  if (lower === '!ajuda' || lower === '!help') {
    await waManager.sendDirect(workspaceId, remoteJid, {
      text: [
        '🤖 *Comandos Afiliado HUB*',
        '',
        '• Cole qualquer *link de produto* (Shopee, KaBuM!, Mercado Livre) para converter e pré-visualizar',
        '• *!postar* — Aprova a última oferta convertida com prioridade máxima',
        '• *!status* — Mostra resumo do workspace e fila',
        '• *!pausar* — Pausa os envios automáticos',
        '• *!retomar* — Retoma os envios automáticos',
      ].join('\n'),
    });
    return;
  }

  if (lower === '!pausar') {
    await db.workspace.update({
      where: { id: workspaceId },
      data: { settings: { ...settings, paused: true } },
    });
    await waManager.sendDirect(workspaceId, remoteJid, {
      text: '⏸️ Envios automáticos *pausados* para este workspace.',
    });
    return;
  }

  if (lower === '!retomar') {
    await db.workspace.update({
      where: { id: workspaceId },
      data: { settings: { ...settings, paused: false } },
    });
    await waManager.sendDirect(workspaceId, remoteJid, {
      text: '▶️ Envios automáticos *retomados* para este workspace.',
    });
    return;
  }

  if (lower === '!status') {
    const dayStart = getDayStartInTimezone(new Date(), settings.timezone);
    const [pendingCount, approvedCount, sentToday] = await Promise.all([
      db.offer.count({ where: { workspaceId, status: 'pending' } }),
      db.offer.count({ where: { workspaceId, status: 'approved' } }),
      db.dispatch.count({
        where: {
          channel: { workspaceId },
          status: 'sent',
          sentAt: { gte: dayStart },
        },
      }),
    ]);

    const waStatus = waManager.getStatus(workspaceId);
    const brTime = DateTime.now().setZone(settings.timezone).toFormat('HH:mm');

    await waManager.sendDirect(workspaceId, remoteJid, {
      text: [
        `📊 *Status — ${workspace.name}* (${brTime})`,
        `• Automação: ${settings.paused ? '⏸️ Pausada' : '▶️ Ativa'}`,
        `• WhatsApp: ${waStatus}`,
        `• Pendentes: ${pendingCount}`,
        `• Aprovadas na fila: ${approvedCount}`,
        `• Enviadas hoje: ${sentToday}`,
      ].join('\n'),
    });
    return;
  }

  if (lower === '!postar') {
    const offerId = await redis.get(lastConvKey);
    if (!offerId) {
      await waManager.sendDirect(workspaceId, remoteJid, {
        text: '⚠️ Nenhuma oferta convertida recentemente. Envie um link primeiro.',
      });
      return;
    }

    await db.offer.update({
      where: { id: offerId },
      data: { status: 'approved', priority: 100 },
    });

    await waManager.sendDirect(workspaceId, remoteJid, {
      text: '🚀 Oferta aprovada com *prioridade 100*! Será enviada no próximo ciclo da fila.',
    });
    return;
  }

  // Se contém URL, converte a primeira URL encontrada
  const urls = extractUrls(trimmed);
  if (urls.length > 0 && urls[0]) {
    try {
      const result = await convertUrl(db, workspaceId, urls[0], {
        rawText: trimmed,
        titleHint: previewTitle,
      });
      await redis.set(lastConvKey, result.offer.id, 'EX', 3600);
      await waManager.sendDirect(workspaceId, remoteJid, {
        text: `${result.preview}\n\n_Envie *!postar* para aprovar com prioridade máxima._`,
        imageUrl: result.product.imageUrl,
      });
    } catch (err) {
      logger.warn({ err, url: urls[0] }, '[WA Commands] Falha ao converter URL');
      await waManager.sendDirect(workspaceId, remoteJid, {
        text: `❌ Não foi possível converter o link: ${err instanceof Error ? err.message : 'erro desconhecido'}`,
      });
    }
  }
}
