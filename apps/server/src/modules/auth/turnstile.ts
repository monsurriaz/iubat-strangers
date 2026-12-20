import type { AppConfig } from '../../config.js';
import { logger } from '../../logger.js';

/** Cloudflare's published always-pass test secret for local development only. */
export const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';

export type TurnstileVerifier = (token: string | undefined, ip: string) => Promise<boolean>;

export class TurnstilePassCache {
  private readonly passedUntil = new Map<string, number>();

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  hasValidPass(userId: string): boolean {
    const exp = this.passedUntil.get(userId);
    if (!exp) return false;
    if (exp <= this.now()) {
      this.passedUntil.delete(userId);
      return false;
    }
    return true;
  }

  grant(userId: string): void {
    this.passedUntil.set(userId, this.now() + this.ttlMs);
  }
}

export function createTurnstileVerifier(config: AppConfig): TurnstileVerifier {
  const secret =
    config.turnstileSecret || (config.nodeEnv === 'development' ? TURNSTILE_TEST_SECRET : '');

  return async (token: string | undefined, ip: string): Promise<boolean> => {
    if (!secret) {
      // If unconfigured in test/local non-prod, allow only outside production.
      return config.nodeEnv !== 'production';
    }

    // In local dev with Cloudflare's published test secret, allow empty token fallback
    // only if the client explicitly sent the dev-bypass token? No — always verify the real token!
    if (!token || token.trim().length === 0) {
      return false;
    }

    try {
      const body = new URLSearchParams({
        secret,
        response: token,
        ...(ip ? { remoteip: ip } : {}),
      });
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { success?: unknown };
      return data.success === true;
    } catch (err) {
      logger.warn('turnstile.verify_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  };
}
