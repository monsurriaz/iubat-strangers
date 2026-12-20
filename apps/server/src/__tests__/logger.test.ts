import { describe, expect, it } from 'vitest';
import { redactValue } from '../logger.js';

describe('logger redaction', () => {
  it('redacts sensitive message, identity, and auth fields recursively', () => {
    const result = redactValue({
      socketId: 'sock-1',
      text: 'secret stranger message',
      body: 'another secret',
      email: '12345678@iubat.edu',
      backupCode: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF',
      token: 'jwt-value',
      nested: {
        password: 'super-secret-password',
        totp: '123456',
        ok: true,
      },
    });

    expect(result).toEqual({
      socketId: 'sock-1',
      text: '[REDACTED]',
      body: '[REDACTED]',
      email: '[REDACTED]',
      backupCode: '[REDACTED]',
      token: '[REDACTED]',
      nested: {
        password: '[REDACTED]',
        totp: '[REDACTED]',
        ok: true,
      },
    });
  });
});
