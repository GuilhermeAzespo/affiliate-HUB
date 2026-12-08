/**
 * OAuth e armazenamento de tokens da API oficial do Mercado Livre.
 *
 * - Client ID / Client Secret do app ficam nas credenciais (criptografadas) do workspace.
 * - Os tokens ficam em AppSetting `ml:token:<userId>` (criptografados), um registro por
 *   CONTA do ML — vários workspaces podem apontar para a mesma conta (config.mlApi.userId).
 *   Isso é necessário porque o refresh token do ML é de uso único: duas cópias independentes
 *   se invalidariam mutuamente.
 */
import { randomBytes } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { getEnv } from '../config/env.js';
import { getDefaultCache, type CacheStore } from '../lib/cache.js';
import { decryptJson, encryptJson } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import {
  buildAuthorizationUrl,
  createPkcePair,
  exchangeAuthorizationCode,
  getMe,
  MlApiError,
  refreshAccessToken,
  tokenNeedsRefresh,
  type MlAppCredentials,
  type MlTokenSet,
} from '../platforms/mercadolivre/api.js';
import type { FetchLike } from '../lib/http.js';

const STATE_TTL_SECONDS = 20 * 60;
const CALLBACK_PATH = '/api/ml/oauth/callback';

export interface MlApiStatus {
  connected: boolean;
  userId?: string;
  nickname?: string;
  connectedAt?: string;
  lastError?: string | null;
}

interface StoredMlToken extends MlTokenSet {
  clientId: string;
  clientSecret: string;
  nickname?: string;
}

interface OAuthState {
  workspaceId: string;
  verifier: string;
  redirectUri: string;
}

function tokenKey(userId: string): string {
  return `ml:token:${userId}`;
}

export function defaultMlRedirectUri(): string | null {
  const base = getEnv().PUBLIC_URL?.replace(/\/+$/, '');
  return base ? `${base}${CALLBACK_PATH}` : null;
}

async function loadAccount(db: PrismaClient, workspaceId: string) {
  const account = await db.platformAccount.findUnique({
    where: { workspaceId_platform: { workspaceId, platform: 'mercadolivre' } },
  });
  const config = ((account?.config as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  let credentials: Record<string, unknown> = {};
  if (account?.credentialsEnc) {
    try {
      credentials = decryptJson(account.credentialsEnc);
    } catch {
      credentials = {};
    }
  }
  return { account, config, credentials };
}

export function readMlApiStatus(config: Record<string, unknown>): MlApiStatus {
  const raw = (config.mlApi ?? {}) as Partial<MlApiStatus>;
  return {
    connected: Boolean(raw.connected && raw.userId),
    userId: raw.userId,
    nickname: raw.nickname,
    connectedAt: raw.connectedAt,
    lastError: raw.lastError ?? null,
  };
}

async function patchMlConfig(
  db: PrismaClient,
  workspaceId: string,
  patch: (config: Record<string, unknown>) => Record<string, unknown>,
): Promise<void> {
  const { account, config } = await loadAccount(db, workspaceId);
  const next = patch(config) as Prisma.InputJsonValue;
  if (account) {
    await db.platformAccount.update({ where: { id: account.id }, data: { config: next } });
  } else {
    await db.platformAccount.create({
      data: { workspaceId, platform: 'mercadolivre', enabled: true, config: next },
    });
  }
}

async function getMlApp(db: PrismaClient, workspaceId: string): Promise<MlAppCredentials> {
  const { config, credentials } = await loadAccount(db, workspaceId);
  const clientId = String(credentials.mlClientId ?? '').trim();
  const clientSecret = String(credentials.mlClientSecret ?? '').trim();
  const redirectUri = String(config.mlRedirectUri ?? '').trim() || defaultMlRedirectUri();

  if (!clientId || !clientSecret) {
    throw new Error('Salve o Client ID e o Client Secret do seu app do Mercado Livre antes de conectar.');
  }
  if (!redirectUri) {
    throw new Error(
      'Defina PUBLIC_URL no .env (ex.: https://seu-dominio.com) ou informe a Redirect URI manualmente.',
    );
  }
  return { clientId, clientSecret, redirectUri };
}

// ---------------------------------------------------------------------------
// Fluxo OAuth
// ---------------------------------------------------------------------------

export async function startMlOAuth(
  db: PrismaClient,
  workspaceId: string,
  cache: CacheStore = getDefaultCache(),
): Promise<{ url: string; redirectUri: string }> {
  const app = await getMlApp(db, workspaceId);
  const state = randomBytes(24).toString('base64url');
  const { verifier, challenge } = createPkcePair();

  const payload: OAuthState = { workspaceId, verifier, redirectUri: app.redirectUri };
  await cache.set(`ahub:ml:oauth:${state}`, JSON.stringify(payload), STATE_TTL_SECONDS);

  return { url: buildAuthorizationUrl(app, state, challenge), redirectUri: app.redirectUri };
}

/** Aceita a URL completa para onde o ML redirecionou (fallback manual) e extrai code/state. */
export function parseOAuthRedirect(input: string): { code: string; state: string } | null {
  try {
    const u = new URL(input.trim());
    const code = u.searchParams.get('code');
    const state = u.searchParams.get('state');
    return code && state ? { code, state } : null;
  } catch {
    return null;
  }
}

export async function completeMlOAuth(
  db: PrismaClient,
  params: { code: string; state: string },
  opts: { cache?: CacheStore; fetchImpl?: FetchLike } = {},
): Promise<{ workspaceId: string; nickname: string; userId: string }> {
  const cache = opts.cache ?? getDefaultCache();
  const stateKey = `ahub:ml:oauth:${params.state}`;
  const rawState = await cache.get(stateKey);
  if (!rawState) {
    throw new Error('Autorização expirada ou inválida. Clique em "Conectar" novamente.');
  }
  await cache.del(stateKey);
  const state = JSON.parse(rawState) as OAuthState;

  const app = { ...(await getMlApp(db, state.workspaceId)), redirectUri: state.redirectUri };
  const token = await exchangeAuthorizationCode(app, params.code, state.verifier, opts.fetchImpl);
  const me = await getMe({ accessToken: token.accessToken, fetchImpl: opts.fetchImpl, skipRateLimit: true });
  const userId = String(me.id ?? token.userId);

  await saveToken(db, {
    ...token,
    userId,
    clientId: app.clientId,
    clientSecret: app.clientSecret,
    nickname: me.nickname,
  });

  await patchMlConfig(db, state.workspaceId, (config) => ({
    ...config,
    mlApi: {
      connected: true,
      userId,
      nickname: me.nickname,
      connectedAt: new Date().toISOString(),
      lastError: null,
    } satisfies MlApiStatus,
  }));

  logger.info({ workspaceId: state.workspaceId, mlUser: me.nickname }, '[ML API] Conta conectada');
  return { workspaceId: state.workspaceId, nickname: me.nickname, userId };
}

export async function disconnectMlApi(db: PrismaClient, workspaceId: string): Promise<void> {
  const { config } = await loadAccount(db, workspaceId);
  const status = readMlApiStatus(config);

  await patchMlConfig(db, workspaceId, (cfg) => ({ ...cfg, mlApi: { connected: false } }));

  if (!status.userId) return;
  // Apaga o token só se nenhum outro workspace ainda usa esta conta do ML.
  const others = await db.platformAccount.findMany({
    where: { platform: 'mercadolivre', NOT: { workspaceId } },
    select: { config: true },
  });
  const stillUsed = others.some((o) => {
    const s = readMlApiStatus((o.config as Record<string, unknown>) ?? {});
    return s.connected && s.userId === status.userId;
  });
  if (!stillUsed) {
    await db.appSetting.deleteMany({ where: { key: tokenKey(status.userId) } });
  }
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

async function saveToken(db: PrismaClient, token: StoredMlToken): Promise<void> {
  const value = { enc: encryptJson(token) } as Prisma.InputJsonValue;
  await db.appSetting.upsert({
    where: { key: tokenKey(token.userId) },
    create: { key: tokenKey(token.userId), value },
    update: { value },
  });
}

async function loadToken(db: PrismaClient, userId: string): Promise<StoredMlToken | null> {
  const row = await db.appSetting.findUnique({ where: { key: tokenKey(userId) } });
  const enc = (row?.value as { enc?: unknown } | null)?.enc;
  if (typeof enc !== 'string') return null;
  try {
    return decryptJson<StoredMlToken>(enc);
  } catch {
    return null;
  }
}

const inflightRefresh = new Map<string, Promise<StoredMlToken>>();

async function refreshOnce(
  db: PrismaClient,
  userId: string,
  fetchImpl?: FetchLike,
): Promise<StoredMlToken> {
  const existing = inflightRefresh.get(userId);
  if (existing) return existing;

  const run = (async () => {
    // Relê do banco: outro processo pode ter renovado agora há pouco.
    const current = await loadToken(db, userId);
    if (!current) throw new MlApiError(401, 'Token do Mercado Livre não encontrado. Conecte novamente.');
    if (!tokenNeedsRefresh(current)) return current;

    const next = await refreshAccessToken(current, current.refreshToken, fetchImpl);
    const stored: StoredMlToken = {
      ...current,
      ...next,
      userId: current.userId,
    };
    await saveToken(db, stored);
    logger.info({ mlUserId: userId }, '[ML API] Access token renovado');
    return stored;
  })();

  inflightRefresh.set(userId, run);
  try {
    return await run;
  } finally {
    inflightRefresh.delete(userId);
  }
}

/**
 * Devolve um access token válido para o workspace, renovando se necessário.
 * Retorna null quando a API não está conectada (o chamador cai no modo sem API).
 */
export async function getMlAccessToken(
  db: PrismaClient,
  workspaceId: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<string | null> {
  const { config } = await loadAccount(db, workspaceId);
  const status = readMlApiStatus(config);
  if (!status.connected || !status.userId) return null;

  try {
    let token = await loadToken(db, status.userId);
    if (!token) throw new MlApiError(401, 'Token do Mercado Livre não encontrado. Conecte novamente.');
    if (tokenNeedsRefresh(token)) {
      token = await refreshOnce(db, status.userId, opts.fetchImpl);
    }
    return token.accessToken;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isAuthError =
      err instanceof MlApiError && (err.status === 400 || err.status === 401 || err.code === 'invalid_grant');
    logger.warn({ err, workspaceId }, '[ML API] Falha ao obter access token');
    if (isAuthError) {
      // Autorização revogada/expirada: marca como desconectado para o usuário reconectar.
      await patchMlConfig(db, workspaceId, (cfg) => ({
        ...cfg,
        mlApi: { ...readMlApiStatus(cfg), connected: false, lastError: message },
      }));
    }
    return null;
  }
}
