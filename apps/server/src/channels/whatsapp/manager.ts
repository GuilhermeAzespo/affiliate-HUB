import EventEmitter from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import { DateTime } from 'luxon';
import { getEnv } from '../../config/env.js';
import { getDb } from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { getRedis } from '../../lib/redis.js';

export type WaConnectionStatus = 'disconnected' | 'connecting' | 'qr' | 'connected';

export interface WaGroupInfo {
  jid: string;
  name: string;
  participantCount: number;
  isAdmin: boolean;
}

export interface WaSendPayload {
  text: string;
  imageUrl?: string | null;
}

export class WaRateLimitError extends Error {
  readonly retryAfterMs: number;

  constructor(message: string, retryAfterMs = 30 * 60_000) {
    super(message);
    this.name = 'WaRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

interface SessionEntry {
  socket: WASocket | null;
  status: WaConnectionStatus;
  qr: string | null;
  reconnectAttempts: number;
  reconnectTimer: NodeJS.Timeout | null;
}

const HOURLY_CAP = 60;
const WARMUP_DAILY_CAP = 50;

export function normalizeJidDigits(jid?: string | null): string | null {
  if (!jid) return null;
  const userPart = jid.split('@')[0] ?? '';
  const baseUser = userPart.split(':')[0] ?? '';
  const digits = baseUser.replace(/\D/g, '');
  return digits.length > 0 ? digits : null;
}

function randomDelayMs(minMs: number, maxMs: number): Promise<void> {
  const ms = minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateOverlimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const statusCode =
    typeof err === 'object' && err !== null && 'output' in err
      ? (err as { output?: { statusCode?: number } }).output?.statusCode
      : undefined;
  return (
    statusCode === 429 ||
    msg.includes('rate-overlimit') ||
    msg.includes('429') ||
    msg.includes('too many')
  );
}

export class WhatsAppManager extends EventEmitter {
  private readonly sessions = new Map<string, SessionEntry>();
  private messageHandler: ((workspaceId: string, msg: WAMessage) => Promise<void>) | null = null;

  setMessageHandler(handler: (workspaceId: string, msg: WAMessage) => Promise<void>): void {
    this.messageHandler = handler;
  }

  private authDir(workspaceId: string): string {
    return path.resolve(getEnv().DATA_DIR, 'wa', workspaceId);
  }

  getStatus(workspaceId: string): WaConnectionStatus {
    return this.sessions.get(workspaceId)?.status ?? 'disconnected';
  }

  getQr(workspaceId: string): string | null {
    return this.sessions.get(workspaceId)?.qr ?? null;
  }

  getBotIdentity(workspaceId: string): { pnDigits: string | null; lidDigits: string | null } {
    const user = this.sessions.get(workspaceId)?.socket?.user;
    return {
      pnDigits: normalizeJidDigits(user?.id),
      lidDigits: normalizeJidDigits(user?.lid),
    };
  }

  private async persistStatus(
    workspaceId: string,
    status: WaConnectionStatus,
    phone?: string | null,
  ): Promise<void> {
    try {
      const db = getDb();
      await db.waSession.upsert({
        where: { workspaceId },
        create: {
          workspaceId,
          status,
          ...(phone !== undefined ? { phone } : {}),
          ...(status === 'connected' ? { lastConnectedAt: new Date() } : {}),
        },
        update: {
          status,
          ...(phone !== undefined ? { phone } : {}),
          ...(status === 'connected' ? { lastConnectedAt: new Date() } : {}),
        },
      });
    } catch (err) {
      logger.warn({ err, workspaceId }, '[WA] Falha ao persistir status no banco');
    }
  }

  async connect(workspaceId: string): Promise<{ status: string }> {
    const existing = this.sessions.get(workspaceId);
    if (existing?.status === 'connected') {
      return { status: 'already_connected' };
    }
    if (existing?.reconnectTimer) {
      clearTimeout(existing.reconnectTimer);
      existing.reconnectTimer = null;
    }
    if (existing?.socket) {
      try {
        existing.socket.end(undefined);
      } catch {
        // ignore close errors
      }
    }

    const authPath = this.authDir(workspaceId);
    fs.mkdirSync(authPath, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(authPath);
    const { version } = await fetchLatestBaileysVersion();

    const baileysLogger = logger.child({ module: 'baileys', workspaceId });
    baileysLogger.level = 'warn';

    const socket = makeWASocket({
      version,
      logger: baileysLogger,
      auth: state,
      printQRInTerminal: false,
      browser: ['AfiliadoHub', 'Chrome', '131.0.0'],
      generateHighQualityLinkPreview: true,
    });

    const entry: SessionEntry = {
      socket,
      status: 'connecting',
      qr: null,
      reconnectAttempts: existing?.reconnectAttempts ?? 0,
      reconnectTimer: null,
    };
    this.sessions.set(workspaceId, entry);
    this.emit('status', { workspaceId, status: 'connecting' });
    void this.persistStatus(workspaceId, 'connecting');

    socket.ev.on('creds.update', saveCreds);

    socket.ev.on('connection.update', (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        entry.qr = qr;
        entry.status = 'qr';
        this.emit('qr', { workspaceId, qr });
        this.emit('status', { workspaceId, status: 'qr' });
        void this.persistStatus(workspaceId, 'qr');
      }

      if (connection === 'open') {
        entry.status = 'connected';
        entry.qr = null;
        entry.reconnectAttempts = 0;
        const phone = normalizeJidDigits(socket.user?.id);
        this.emit('status', { workspaceId, status: 'connected', phone });
        void this.persistStatus(workspaceId, 'connected', phone);
        logger.info({ workspaceId, phone }, '[WA] Sessão conectada');
      }

      if (connection === 'close') {
        const statusCode =
          (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output
            ?.statusCode;

        entry.status = 'disconnected';
        entry.qr = null;

        if (statusCode === DisconnectReason.loggedOut) {
          logger.warn({ workspaceId }, '[WA] Sessão deslogada pelo usuário — limpando auth');
          fs.rmSync(authPath, { recursive: true, force: true });
          this.sessions.delete(workspaceId);
          this.emit('status', { workspaceId, status: 'disconnected', loggedOut: true });
          void this.persistStatus(workspaceId, 'disconnected', null);
          return;
        }

        this.emit('status', { workspaceId, status: 'disconnected' });
        void this.persistStatus(workspaceId, 'disconnected');

        const delayMs = Math.min(5 * 60_000, 5_000 * Math.pow(2, entry.reconnectAttempts));
        entry.reconnectAttempts += 1;
        logger.info(
          { workspaceId, statusCode, delayMs, attempt: entry.reconnectAttempts },
          '[WA] Reconectando com backoff...',
        );
        entry.reconnectTimer = setTimeout(() => {
          void this.connect(workspaceId).catch((err) => {
            logger.error({ err, workspaceId }, '[WA] Erro na reconexão');
          });
        }, delayMs);
      }
    });

    socket.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' || !this.messageHandler) return;
      for (const msg of messages) {
        try {
          await this.messageHandler(workspaceId, msg);
        } catch (err) {
          logger.error({ err, workspaceId }, '[WA] Erro ao processar mensagem recebida');
        }
      }
    });

    return { status: 'connecting' };
  }

  async disconnect(workspaceId: string): Promise<void> {
    const entry = this.sessions.get(workspaceId);
    if (entry?.reconnectTimer) {
      clearTimeout(entry.reconnectTimer);
    }
    if (entry?.socket) {
      try {
        await entry.socket.logout();
      } catch {
        try {
          entry.socket.end(undefined);
        } catch {
          // ignore
        }
      }
    }

    const authPath = this.authDir(workspaceId);
    fs.rmSync(authPath, { recursive: true, force: true });
    this.sessions.delete(workspaceId);
    this.emit('status', { workspaceId, status: 'disconnected' });
    await this.persistStatus(workspaceId, 'disconnected', null);
  }

  async listGroups(workspaceId: string): Promise<WaGroupInfo[]> {
    const entry = this.sessions.get(workspaceId);
    if (!entry?.socket || entry.status !== 'connected') {
      throw new Error('WhatsApp não conectado para este workspace');
    }

    const botPn = normalizeJidDigits(entry.socket.user?.id);
    const botLid = normalizeJidDigits(entry.socket.user?.lid);

    const groups = await entry.socket.groupFetchAllParticipating();
    return Object.entries(groups).map(([jid, meta]) => {
      const participants = meta.participants ?? [];
      const me = participants.find((p) => {
        const pId = normalizeJidDigits(p.id);
        const pLid = normalizeJidDigits(p.lid);
        const pPhone = normalizeJidDigits(p.phoneNumber);
        return (
          (botPn != null && (pId === botPn || pPhone === botPn)) ||
          (botLid != null && (pId === botLid || pLid === botLid))
        );
      });

      const isAdmin = Boolean(
        me &&
          (me.admin === 'admin' ||
            me.admin === 'superadmin' ||
            me.isAdmin === true ||
            me.isSuperAdmin === true),
      );

      return {
        jid,
        name: meta.subject,
        participantCount: participants.length,
        isAdmin,
      };
    });
  }

  async send(
    workspaceId: string,
    targetJid: string,
    payload: WaSendPayload,
  ): Promise<string | null> {
    const entry = this.sessions.get(workspaceId);
    if (!entry?.socket || entry.status !== 'connected') {
      throw new Error('WhatsApp não conectado para este workspace');
    }

    const redis = getRedis();
    const pausedKey = `ahub:wa:paused:${workspaceId}`;
    const pausedUntil = await redis.get(pausedKey);
    if (pausedUntil) {
      throw new WaRateLimitError('Sessão WhatsApp pausada temporariamente por limite de taxa');
    }

    const db = getDb();
    const waSession = await db.waSession.findUnique({ where: { workspaceId } });
    const dailyCap = waSession?.warmup
      ? Math.min(waSession.dailySendCap, WARMUP_DAILY_CAP)
      : (waSession?.dailySendCap ?? 300);

    const nowBr = DateTime.now().setZone('America/Sao_Paulo');
    const hourKey = `ahub:wa:${workspaceId}:h:${nowBr.toFormat('yyyyMMddHH')}`;
    const dayKey = `ahub:wa:${workspaceId}:d:${nowBr.toFormat('yyyyMMdd')}`;

    const [hourCountStr, dayCountStr] = await Promise.all([
      redis.get(hourKey),
      redis.get(dayKey),
    ]);
    const hourCount = parseInt(hourCountStr ?? '0', 10);
    const dayCount = parseInt(dayCountStr ?? '0', 10);

    if (hourCount >= HOURLY_CAP) {
      throw new WaRateLimitError(`Limite horário de ${HOURLY_CAP} mensagens atingido`);
    }
    if (dayCount >= dailyCap) {
      throw new WaRateLimitError(`Limite diário de ${dailyCap} mensagens atingido`, 60 * 60_000);
    }

    const sock = entry.socket;
    try {
      await sock.presenceSubscribe(targetJid).catch(() => {});
      await sock.sendPresenceUpdate('composing', targetJid);
      await randomDelayMs(2000, 4000);
      await sock.sendPresenceUpdate('paused', targetJid);
    } catch {
      // presença é best-effort
    }

    try {
      const sent = payload.imageUrl
        ? await sock.sendMessage(targetJid, {
            image: { url: payload.imageUrl },
            caption: payload.text,
          })
        : await sock.sendMessage(targetJid, {
            text: payload.text,
          });

      const hNext = await redis.incr(hourKey);
      if (hNext === 1) await redis.expire(hourKey, 3600);
      const dNext = await redis.incr(dayKey);
      if (dNext === 1) await redis.expire(dayKey, 86400);

      return sent?.key?.id ?? null;
    } catch (err) {
      if (isRateOverlimitError(err)) {
        await redis.set(pausedKey, String(Date.now() + 30 * 60_000), 'EX', 30 * 60);
        logger.error({ workspaceId }, '[WA] Rate limit (429/rate-overlimit) — sessão pausada por 30 min');
        throw new WaRateLimitError('Rate limit do WhatsApp — sessão pausada por 30 minutos');
      }
      throw err;
    }
  }

  async sendDirect(
    workspaceId: string,
    targetJid: string,
    payload: WaSendPayload,
  ): Promise<void> {
    const entry = this.sessions.get(workspaceId);
    if (!entry?.socket || entry.status !== 'connected') {
      throw new Error('WhatsApp não conectado');
    }
    if (payload.imageUrl) {
      try {
        await entry.socket.sendMessage(targetJid, {
          image: { url: payload.imageUrl },
          caption: payload.text,
        });
        return;
      } catch {
        // fallback para texto se imagem falhar no preview
      }
    }
    await entry.socket.sendMessage(targetJid, { text: payload.text });
  }

  async reconnectAll(workspaceIds: string[]): Promise<void> {
    for (const id of workspaceIds) {
      const dir = this.authDir(id);
      if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
        logger.info({ workspaceId: id }, '[WA] Reconectando sessão salva');
        await this.connect(id).catch((err) => {
          logger.error({ err, workspaceId: id }, '[WA] Erro ao reconectar no boot');
        });
      }
    }
  }

  async closeAll(): Promise<void> {
    for (const [, entry] of this.sessions) {
      if (entry.reconnectTimer) clearTimeout(entry.reconnectTimer);
      try {
        entry.socket?.end(undefined);
      } catch {
        // ignore
      }
    }
  }
}

export const waManager = new WhatsAppManager();
