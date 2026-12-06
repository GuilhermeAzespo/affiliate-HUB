import crypto from 'node:crypto';
import { getEnv } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const VERSION_PREFIX = 'v1';

export function parseEncryptionKey(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('ENCRYPTION_KEY inválida: esperado 32 bytes em base64');
  }
  return key;
}

export function encryptJsonWithKey(data: unknown, key: Buffer): string {
  if (key.length !== 32) {
    throw new Error('Chave de criptografia deve ter 32 bytes');
  }
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    VERSION_PREFIX,
    iv.toString('base64'),
    authTag.toString('base64'),
    ciphertext.toString('base64'),
  ].join(':');
}

export function decryptJsonWithKey<T = Record<string, unknown>>(
  payload: string,
  key: Buffer,
): T {
  if (key.length !== 32) {
    throw new Error('Chave de criptografia deve ter 32 bytes');
  }

  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error('Formato de payload criptografado inválido');
  }

  const iv = Buffer.from(parts[1]!, 'base64');
  const authTag = Buffer.from(parts[2]!, 'base64');
  const ciphertext = Buffer.from(parts[3]!, 'base64');

  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error('IV ou AuthTag inválidos');
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString('utf8');

  return JSON.parse(plaintext) as T;
}

export function encryptJson(data: unknown): string {
  const key = parseEncryptionKey(getEnv().ENCRYPTION_KEY);
  return encryptJsonWithKey(data, key);
}

export function decryptJson<T = Record<string, unknown>>(payload: string): T {
  const key = parseEncryptionKey(getEnv().ENCRYPTION_KEY);
  return decryptJsonWithKey<T>(payload, key);
}
