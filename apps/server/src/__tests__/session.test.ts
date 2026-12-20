import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signUserToken, verifyUserToken } from '../modules/auth/session.js';

const SECRET = 'test-jwt-secret-1234567890';

describe('HS256 user session tokens', () => {
  it('signs and verifies a valid 30-day user JWT', () => {
    const now = 1_700_000_000_000;
    const token = signUserToken('user-uuid-1', SECRET, 30, now);
    const claims = verifyUserToken(token, SECRET, now + 1000);

    expect(claims).not.toBeNull();
    expect(claims?.sub).toBe('user-uuid-1');
    expect(claims?.typ).toBe('user');
    expect(claims?.exp).toBe(Math.floor(now / 1000) + 30 * 86_400);
  });

  it('rejects expired, tampered, wrong-secret, and alg:none tokens', () => {
    const now = 1_700_000_000_000;
    const token = signUserToken('user-uuid-1', SECRET, 30, now);

    // Expired
    expect(verifyUserToken(token, SECRET, now + 31 * 86_400 * 1000)).toBeNull();

    // Wrong secret
    expect(verifyUserToken(token, 'other-secret', now)).toBeNull();

    // Tampered payload
    const [h, , s] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: 'attacker', typ: 'user', iat: 1, exp: 9_999_999_999 }),
    ).toString('base64url');
    expect(verifyUserToken(`${h}.${forgedPayload}.${s}`, SECRET, now)).toBeNull();

    // alg: none attack
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString(
      'base64url',
    );
    expect(verifyUserToken(`${noneHeader}.${forgedPayload}.`, SECRET, now)).toBeNull();

    // Wrong typ claim
    const wrongTypPayload = Buffer.from(
      JSON.stringify({ sub: 'admin-1', typ: 'admin', iat: 1, exp: 9_999_999_999 }),
    ).toString('base64url');
    const validHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
      'base64url',
    );
    const sig = crypto
      .createHmac('sha256', SECRET)
      .update(`${validHeader}.${wrongTypPayload}`)
      .digest('base64url');
    expect(verifyUserToken(`${validHeader}.${wrongTypPayload}.${sig}`, SECRET, now)).toBeNull();
  });
});
