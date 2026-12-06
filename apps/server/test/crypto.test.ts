import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptJsonWithKey,
  encryptJsonWithKey,
  parseEncryptionKey,
} from '../src/lib/crypto.js';

describe('crypto (AES-256-GCM)', () => {
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);

  it('cifra e decifra um objeto JSON corretamente (roundtrip)', () => {
    const secret = {
      appId: '123456',
      secret: 'super-secret-token-!@#',
      nested: { mattTool: 98765, mattWord: 'minhatag' },
    };

    const encrypted = encryptJsonWithKey(secret, keyA);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain('super-secret-token');

    const decrypted = decryptJsonWithKey<typeof secret>(encrypted, keyA);
    expect(decrypted).toEqual(secret);
  });

  it('gera ciphertexts diferentes para o mesmo payload (IV aleatório)', () => {
    const data = { token: 'abc' };
    const e1 = encryptJsonWithKey(data, keyA);
    const e2 = encryptJsonWithKey(data, keyA);
    expect(e1).not.toBe(e2);
  });

  it('falha ao decifrar com chave errada', () => {
    const encrypted = encryptJsonWithKey({ secret: 'xyz' }, keyA);
    expect(() => decryptJsonWithKey(encrypted, keyB)).toThrow();
  });

  it('falha quando o payload é adulterado', () => {
    const encrypted = encryptJsonWithKey({ secret: 'xyz' }, keyA);
    const parts = encrypted.split(':');
    const tampered = [parts[0], parts[1], parts[2], Buffer.from('tampered').toString('base64')].join(':');
    expect(() => decryptJsonWithKey(tampered, keyA)).toThrow();
  });

  it('valida tamanho da chave base64 em parseEncryptionKey', () => {
    const validBase64 = keyA.toString('base64');
    expect(parseEncryptionKey(validBase64).equals(keyA)).toBe(true);

    const shortBase64 = crypto.randomBytes(16).toString('base64');
    expect(() => parseEncryptionKey(shortBase64)).toThrow();
  });
});
