import { Bot } from 'grammy';
import { getEnv } from '../../config/env.js';
import { decryptJson, encryptJson } from '../../lib/crypto.js';
import { getDb } from '../../lib/db.js';
import { getLimiter } from '../../lib/limiters.js';
import { logger } from '../../lib/logger.js';
import { whatsappToTelegramHtml } from './format.js';

const APP_SETTING_BOT_KEY = 'telegram_bot';

export interface TelegramBotStatus {
  configured: boolean;
  username: string | null;
  firstName: string | null;
  source: 'db' | 'env' | null;
}

export class TelegramBotManager {
  private cachedToken: string | null = null;
  private cachedBot: Bot | null = null;
  private cachedMe: { username?: string; first_name?: string } | null = null;

  private async resolveToken(): Promise<{ token: string; source: 'db' | 'env' } | null> {
    const db = getDb();
    const setting = await db.appSetting.findUnique({ where: { key: APP_SETTING_BOT_KEY } });
    if (setting?.value && typeof setting.value === 'object' && 'tokenEnc' in setting.value) {
      try {
        const decrypted = decryptJson<{ token: string }>(
          String((setting.value as { tokenEnc: string }).tokenEnc),
        );
        if (decrypted.token) {
          return { token: decrypted.token, source: 'db' };
        }
      } catch (err) {
        logger.warn({ err }, '[Telegram Bot] Falha ao decifrar token do banco');
      }
    }

    const envToken = (() => {
      try {
        return getEnv().TELEGRAM_BOT_TOKEN;
      } catch {
        return process.env.TELEGRAM_BOT_TOKEN;
      }
    })();

    if (envToken) {
      return { token: envToken, source: 'env' };
    }
    return null;
  }

  private async getClient(): Promise<{ bot: Bot; source: 'db' | 'env' } | null> {
    const resolved = await this.resolveToken();
    if (!resolved) {
      this.cachedToken = null;
      this.cachedBot = null;
      this.cachedMe = null;
      return null;
    }

    if (!this.cachedBot || this.cachedToken !== resolved.token) {
      this.cachedToken = resolved.token;
      this.cachedBot = new Bot(resolved.token);
      this.cachedMe = null;
    }

    return { bot: this.cachedBot, source: resolved.source };
  }

  async getBotStatus(): Promise<TelegramBotStatus> {
    const client = await this.getClient();
    if (!client) {
      return { configured: false, username: null, firstName: null, source: null };
    }

    try {
      if (!this.cachedMe) {
        const me = await client.bot.api.getMe();
        this.cachedMe = { username: me.username, first_name: me.first_name };
      }
      return {
        configured: true,
        username: this.cachedMe.username ?? null,
        firstName: this.cachedMe.first_name ?? null,
        source: client.source,
      };
    } catch (err) {
      logger.warn({ err }, '[Telegram Bot] Falha ao consultar getMe');
      return { configured: true, username: null, firstName: null, source: client.source };
    }
  }

  async saveBotToken(rawToken: string): Promise<TelegramBotStatus> {
    const token = rawToken.trim();
    const testBot = new Bot(token);
    const me = await testBot.api.getMe();

    const tokenEnc = encryptJson({ token });
    await getDb().appSetting.upsert({
      where: { key: APP_SETTING_BOT_KEY },
      create: { key: APP_SETTING_BOT_KEY, value: { tokenEnc } },
      update: { value: { tokenEnc } },
    });

    this.cachedToken = token;
    this.cachedBot = testBot;
    this.cachedMe = { username: me.username, first_name: me.first_name };

    return {
      configured: true,
      username: me.username ?? null,
      firstName: me.first_name ?? null,
      source: 'db',
    };
  }

  async clearBotToken(): Promise<void> {
    await getDb()
      .appSetting.deleteMany({ where: { key: APP_SETTING_BOT_KEY } })
      .catch(() => {});
    this.cachedToken = null;
    this.cachedBot = null;
    this.cachedMe = null;
  }

  async send(
    chatId: string,
    payload: { text: string; imageUrl?: string | null },
  ): Promise<string | null> {
    const client = await this.getClient();
    if (!client) {
      throw new Error('Telegram Bot Token não configurado');
    }

    const html = whatsappToTelegramHtml(payload.text);
    const limiter = getLimiter('telegram');

    if (payload.imageUrl && html.length <= 1024) {
      try {
        const msg = await limiter.schedule(() =>
          client.bot.api.sendPhoto(chatId, payload.imageUrl!, {
            caption: html,
            parse_mode: 'HTML',
          }),
        );
        return String(msg.message_id);
      } catch (err) {
        logger.warn({ err, chatId }, '[Telegram Bot] sendPhoto falhou, tentando sendMessage');
      }
    }

    const msg = await limiter.schedule(() =>
      client.bot.api.sendMessage(chatId, html, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: false },
      }),
    );
    return String(msg.message_id);
  }
}

export const telegramBotManager = new TelegramBotManager();
