import { describe, expect, it } from 'vitest';
import { signSessionToken, verifySessionToken } from '../src/http/auth.js';

describe('session auth token (HMAC)', () => {
  const secret = 'super-long-test-secret-with-at-least-32-chars';

  it('assina e verifica token válido', () => {
    const token = signSessionToken({ userId: 'u1', email: 'admin@test.com' }, secret);
    const payload = verifySessionToken(token, secret);
    expect(payload?.userId).toBe('u1');
    expect(payload?.email).toBe('admin@test.com');
  });

  it('rejeita token com assinatura incorreta ou expirado', () => {
    const token = signSessionToken({ userId: 'u1', email: 'admin@test.com' }, secret);
    expect(verifySessionToken(token, 'wrong-secret-with-32-chars-minimum!')).toBeNull();
    expect(verifySessionToken(`${token}x`, secret)).toBeNull();

    const expired = signSessionToken({ userId: 'u1', email: 'admin@test.com' }, secret, -10);
    expect(verifySessionToken(expired, secret)).toBeNull();
  });
});
