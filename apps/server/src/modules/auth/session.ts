import crypto from 'node:crypto';

export interface UserSessionClaims {
  sub: string;
  typ: 'user';
  iat: number;
  exp: number;
}

const JWT_HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString(
  'base64url',
);

function signHmac(input: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(input, 'utf8').digest();
}

export function signUserToken(
  userId: string,
  secret: string,
  ttlDays: number,
  nowMs = Date.now(),
): string {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.floor(ttlDays * 86_400);
  const payload: UserSessionClaims = {
    sub: userId,
    typ: 'user',
    iat,
    exp,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${JWT_HEADER}.${encodedPayload}`;
  const signature = signHmac(signingInput, secret).toString('base64url');
  return `${signingInput}.${signature}`;
}

export function verifyUserToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): UserSessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  let header: unknown;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (
    typeof header !== 'object' ||
    header === null ||
    (header as { alg?: unknown }).alg !== 'HS256'
  ) {
    return null;
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = signHmac(signingInput, secret);
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(signatureB64, 'base64url');
  } catch {
    return null;
  }

  if (actualSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(actualSig, expectedSig)) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (typeof payload !== 'object' || payload === null) return null;
  const claims = payload as Partial<UserSessionClaims>;
  if (
    claims.typ !== 'user' ||
    typeof claims.sub !== 'string' ||
    claims.sub.length === 0 ||
    typeof claims.iat !== 'number' ||
    typeof claims.exp !== 'number'
  ) {
    return null;
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (claims.exp <= nowSec) return null;

  return {
    sub: claims.sub,
    typ: 'user',
    iat: claims.iat,
    exp: claims.exp,
  };
}
