import type { GuestAuthResponse, MeResponse, RestoreAuthResponse } from '@iubat-strangers/shared';
import { ApiError, apiRequest } from './api';

export interface StoredSession {
  userId: string;
  sessionToken: string;
  backupCode?: string;
}

const STORAGE_KEY = 'iubat_strangers_session';

let inFlightGuestRequest: Promise<StoredSession> | null = null;

function readStorage(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStorage(value: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Ignore storage quota/privacy-mode errors; session remains in memory for this load.
  }
}

function removeStorage(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function getStoredSession(): StoredSession | null {
  const raw = readStorage();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.userId !== 'string' || typeof parsed.sessionToken !== 'string') {
      return null;
    }
    return {
      userId: parsed.userId,
      sessionToken: parsed.sessionToken,
      ...(typeof parsed.backupCode === 'string' ? { backupCode: parsed.backupCode } : {}),
    };
  } catch {
    return null;
  }
}

export function saveSession(session: StoredSession): void {
  writeStorage(JSON.stringify(session));
}

export function clearSession(): void {
  removeStorage();
}

export function getBackupCode(): string | null {
  return getStoredSession()?.backupCode ?? null;
}

export function getSessionToken(): string | null {
  return getStoredSession()?.sessionToken ?? null;
}

export function getAuthHeaders(): Record<string, string> {
  const token = getSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function createGuestSession(): Promise<StoredSession> {
  const res = await apiRequest<GuestAuthResponse>('/auth/guest', { method: 'POST' });
  const session: StoredSession = {
    userId: res.userId,
    sessionToken: res.sessionToken,
    backupCode: res.backupCode,
  };
  saveSession(session);
  return session;
}

/**
 * Returns the stored session (validating it with GET /me), or creates a new guest session.
 * Deduplicates concurrent calls (e.g. React StrictMode double effects).
 */
export async function ensureGuestSession(): Promise<StoredSession> {
  if (inFlightGuestRequest) return inFlightGuestRequest;

  inFlightGuestRequest = (async () => {
    const existing = getStoredSession();
    if (existing) {
      try {
        const me = await apiRequest<MeResponse>('/me', { token: existing.sessionToken });
        const verifiedSession: StoredSession = {
          ...existing,
          userId: me.userId,
        };
        saveSession(verifiedSession);
        return verifiedSession;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearSession();
        } else {
          throw err;
        }
      }
    }
    return createGuestSession();
  })();

  try {
    return await inFlightGuestRequest;
  } finally {
    inFlightGuestRequest = null;
  }
}

export async function restoreSessionWithCode(code: string): Promise<StoredSession> {
  const res = await apiRequest<RestoreAuthResponse>('/auth/restore', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
  const normalized = code.trim().toUpperCase();
  const session: StoredSession = {
    userId: res.userId,
    sessionToken: res.sessionToken,
    backupCode: normalized,
  };
  saveSession(session);
  return session;
}
