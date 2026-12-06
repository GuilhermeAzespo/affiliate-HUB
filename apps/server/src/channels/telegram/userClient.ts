import { createRequire } from 'node:module';
import type { TelegramClient } from 'telegram';
import type { NewMessageEvent } from 'telegram/events/NewMessage.js';
import { getEnv } from '../../config/env.js';
import { decryptJson, encryptJson } from '../../lib/crypto.js';
import { getDb } from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { enqueueMirrorMessage } from '../../queues/mirror.js';

const require = createRequire(import.meta.url);
const telegramPkg = require('telegram') as typeof import('telegram');
const { NewMessage } = require('telegram/events') as typeof import('telegram/events');
const { StringSession } = require('telegram/sessions') as typeof import('telegram/sessions');

const APP_SETTING_USER_KEY = 'telegram_user';

interface SavedUserSession {
  apiId: number;
  apiHash: string;
  sessionString: string;
  phone: string;
}

interface PendingLoginState {
  client: TelegramClient;
  apiId: number;
  apiHash: string;
  phone: string;
  phoneCodeHash: string;
  awaiting2fa: boolean;
}

export interface TelegramDialogItem {
  id: string;
  title: string;
  username: string | null;
  isChannel: boolean;
}

export class TelegramUserClientManager {
  private client: TelegramClient | null = null;
  private phone: string | null = null;
  private connected = false;
  private pendingLogin: PendingLoginState | null = null;

  private getEnvApiCreds(): { apiId?: number; apiHash?: string } {
    try {
      const env = getEnv();
      return { apiId: env.TELEGRAM_API_ID, apiHash: env.TELEGRAM_API_HASH };
    } catch {
      return {
        apiId: process.env.TELEGRAM_API_ID ? Number(process.env.TELEGRAM_API_ID) : undefined,
        apiHash: process.env.TELEGRAM_API_HASH,
      };
    }
  }

  getStatus(): {
    connected: boolean;
    phone: string | null;
    pendingStep: 'code' | '2fa' | null;
    hasEnvCredentials: boolean;
  } {
    const envCreds = this.getEnvApiCreds();
    return {
      connected: this.connected,
      phone: this.phone,
      pendingStep: this.pendingLogin
        ? this.pendingLogin.awaiting2fa
          ? '2fa'
          : 'code'
        : null,
      hasEnvCredentials: Boolean(envCreds.apiId && envCreds.apiHash),
    };
  }

  private attachMessageListener(client: TelegramClient): void {
    client.addEventHandler(async (event: NewMessageEvent) => {
      try {
        const message = event.message;
        if (!message || message.out) return;
        const text = (message.message ?? '').trim();
        if (!text || !text.includes('http')) return;

        const chat = await event.getChat().catch(() => null);
        const chatIdStr = event.chatId ? String(event.chatId) : '';
        const username =
          chat && 'username' in chat && typeof chat.username === 'string'
            ? `@${chat.username.toLowerCase()}`
            : null;

        const candidates = [chatIdStr, username].filter((v): v is string => Boolean(v));
        if (candidates.length === 0) return;

        const sources = await getDb().source.findMany({
          where: {
            type: 'telegram_channel',
            active: true,
          },
        });

        for (const src of sources) {
          const norm = src.externalId.trim().toLowerCase();
          const matches =
            norm === chatIdStr.toLowerCase() ||
            (username !== null && (norm === username || `@${norm}` === username));

          if (!matches) continue;

          await enqueueMirrorMessage({
            workspaceId: src.workspaceId,
            sourceId: src.id,
            messageId: `${chatIdStr}_${message.id}`,
            text,
          });
        }
      } catch (err) {
        logger.error({ err }, '[Telegram User] Erro ao processar mensagem recebida');
      }
    }, new NewMessage({ incoming: true }));
  }

  async startLogin(input: {
    apiId?: number;
    apiHash?: string;
    phone: string;
  }): Promise<{ status: 'code_sent' }> {
    const envCreds = this.getEnvApiCreds();
    const apiId = input.apiId ?? envCreds.apiId;
    const apiHash = input.apiHash?.trim() || envCreds.apiHash;

    if (!apiId || !apiHash) {
      throw new Error('Informe API ID e API Hash (ou configure TELEGRAM_API_ID / TELEGRAM_API_HASH)');
    }

    if (this.pendingLogin) {
      await this.pendingLogin.client.disconnect().catch(() => {});
      this.pendingLogin = null;
    }

    const session = new StringSession('');
    const client = new telegramPkg.TelegramClient(session, apiId, apiHash, {
      connectionRetries: 3,
    });
    await client.connect();

    const phone = input.phone.trim();
    const { phoneCodeHash } = await client.sendCode({ apiId, apiHash }, phone);

    this.pendingLogin = {
      client,
      apiId,
      apiHash,
      phone,
      phoneCodeHash,
      awaiting2fa: false,
    };

    return { status: 'code_sent' };
  }

  async confirmCode(input: {
    code?: string;
    password?: string;
  }): Promise<{ status: 'connected' | '2fa_required'; phone?: string }> {
    const pending = this.pendingLogin;
    if (!pending) {
      throw new Error('Nenhum login Telegram em andamento. Solicite o código primeiro.');
    }

    const { client, apiId, apiHash, phone, phoneCodeHash } = pending;

    try {
      if (!pending.awaiting2fa) {
        if (!input.code?.trim()) {
          throw new Error('Informe o código de verificação');
        }
        try {
          await client.invoke(
            new telegramPkg.Api.auth.SignIn({
              phoneNumber: phone,
              phoneCodeHash,
              phoneCode: input.code.trim(),
            }),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('SESSION_PASSWORD_NEEDED')) {
            pending.awaiting2fa = true;
            if (!input.password) {
              return { status: '2fa_required' };
            }
          } else {
            throw err;
          }
        }
      }

      if (pending.awaiting2fa) {
        if (!input.password) {
          return { status: '2fa_required' };
        }
        await client.signInWithPassword(
          { apiId, apiHash },
          {
            password: () => Promise.resolve(input.password!),
            onError: (err) => {
              throw err;
            },
          },
        );
      }

      const sessionString = String(client.session.save());
      const payloadEnc = encryptJson({
        apiId,
        apiHash,
        sessionString,
        phone,
      } satisfies SavedUserSession);

      await getDb().appSetting.upsert({
        where: { key: APP_SETTING_USER_KEY },
        create: { key: APP_SETTING_USER_KEY, value: { payloadEnc } },
        update: { value: { payloadEnc } },
      });

      if (this.client && this.client !== client) {
        await this.client.disconnect().catch(() => {});
      }

      this.client = client;
      this.phone = phone;
      this.connected = true;
      this.pendingLogin = null;
      this.attachMessageListener(client);

      return { status: 'connected', phone };
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Falha na autenticação Telegram');
    }
  }

  async reconnectFromDb(): Promise<void> {
    const setting = await getDb().appSetting.findUnique({ where: { key: APP_SETTING_USER_KEY } });
    if (!setting?.value || typeof setting.value !== 'object' || !('payloadEnc' in setting.value)) {
      return;
    }

    const saved = decryptJson<SavedUserSession>(
      String((setting.value as { payloadEnc: string }).payloadEnc),
    );
    if (!saved.sessionString || !saved.apiId || !saved.apiHash) return;

    const client = new telegramPkg.TelegramClient(
      new StringSession(saved.sessionString),
      saved.apiId,
      saved.apiHash,
      { connectionRetries: 5 },
    );
    await client.connect();

    const authorized = await client.checkAuthorization();
    if (!authorized) {
      logger.warn('[Telegram User] Sessão salva não está mais autorizada');
      await client.disconnect().catch(() => {});
      return;
    }

    this.client = client;
    this.phone = saved.phone;
    this.connected = true;
    this.attachMessageListener(client);
    logger.info({ phone: saved.phone }, '[Telegram User] Reconectado via sessão salva');
  }

  async listDialogs(): Promise<TelegramDialogItem[]> {
    if (!this.client || !this.connected) {
      throw new Error('Telegram User não conectado');
    }

    const dialogs = await this.client.getDialogs({ limit: 80 });
    return dialogs
      .filter((d) => d.isChannel || d.isGroup)
      .map((d) => {
        const entity = d.entity as { username?: string } | undefined;
        return {
          id: d.id ? String(d.id) : '',
          title: d.title || d.name || 'Sem título',
          username: entity?.username ? `@${entity.username}` : null,
          isChannel: Boolean(d.isChannel),
        };
      })
      .filter((d) => d.id.length > 0);
  }

  async disconnect(): Promise<void> {
    if (this.pendingLogin) {
      await this.pendingLogin.client.disconnect().catch(() => {});
      this.pendingLogin = null;
    }
    if (this.client) {
      await this.client.disconnect().catch(() => {});
      this.client = null;
    }
    this.connected = false;
    this.phone = null;
    await getDb()
      .appSetting.deleteMany({ where: { key: APP_SETTING_USER_KEY } })
      .catch(() => {});
  }

  async close(): Promise<void> {
    if (this.pendingLogin) {
      await this.pendingLogin.client.disconnect().catch(() => {});
      this.pendingLogin = null;
    }
    if (this.client) {
      await this.client.disconnect().catch(() => {});
      this.client = null;
    }
    this.connected = false;
  }
}

export const telegramUserClient = new TelegramUserClientManager();
