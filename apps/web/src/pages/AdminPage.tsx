import { useCallback, useEffect, useState } from 'react';
import type { EvidenceSource, ReportStatus, WordLang, WordSeverity } from '@iubat-strangers/shared';
import { ApiError, apiRequest } from '../lib/api';

const ADMIN_TOKEN_KEY = 'iubat_strangers_admin_token';

type AdminTab = 'overview' | 'reports' | 'users' | 'words' | 'audit';

interface DashboardStats {
  live: {
    onlineNow: number;
    searchingNow: number;
    inChatNow: number;
  };
  totalUniqueUsers: number;
  allTimePeakOnline: number;
  todayPeakOnline: number;
  totalMessagesDelivered: number;
  messagesLast24h: number;
  totalChatsStarted: number;
  totalChatsEnded: number;
  totalFlaggedMessages: number;
  totalReportsFiled: number;
  openReports: number;
  activeBans: number;
}

interface ReportItem {
  id: string;
  reporterId: string;
  reportedId: string;
  context: string;
  reason: string;
  note: string | null;
  evidence: Array<{
    id?: string;
    senderId?: string;
    text?: string;
    flagged?: boolean;
    at?: string;
  }> | null;
  evidenceSource: EvidenceSource | null;
  status: ReportStatus;
  createdAt: string;
}

interface UserLookup {
  id: string;
  status: string;
  strikes: number;
  cooldownUntil: string | null;
  bans: Array<{
    id: string;
    reason: string | null;
    until: string | null;
    createdAt: string;
    revokedAt: string | null;
  }>;
}

interface BannedWordItem {
  id: number;
  word: string;
  lang: WordLang;
  severity: WordSeverity;
}

interface AuditLogItem {
  id: string;
  adminId: string;
  action: string;
  target: string | null;
  meta: unknown;
  createdAt: string;
}

export function AdminPage() {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_TOKEN_KEY);
    } catch {
      return null;
    }
  });

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Dashboard state
  const [tab, setTab] = useState<AdminTab>('overview');
  const [notice, setNotice] = useState<string | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [words, setWords] = useState<BannedWordItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // User lookup & ban form
  const [lookupId, setLookupId] = useState('');
  const [lookedUpUser, setLookedUpUser] = useState<UserLookup | null>(null);
  const [banReason, setBanReason] = useState('');
  const [banHours, setBanHours] = useState('');

  // Add word form
  const [newWord, setNewWord] = useState('');
  const [newLang, setNewLang] = useState<WordLang>('en');
  const [newSeverity, setNewSeverity] = useState<WordSeverity>(2);

  const logout = useCallback(() => {
    try {
      window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      // Ignore
    }
    setToken(null);
  }, []);

  const handleAuthError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setNotice(err instanceof Error ? err.message : 'Action failed.');
    },
    [logout],
  );

  const loadTabData = useCallback(
    async (activeTab: AdminTab, authToken: string) => {
      try {
        if (activeTab === 'overview') {
          const data = await apiRequest<{ stats: DashboardStats }>('/admin/dashboard', {
            token: authToken,
          });
          setStats(data.stats);
        } else if (activeTab === 'reports') {
          const data = await apiRequest<{ reports: ReportItem[] }>('/admin/reports', {
            token: authToken,
          });
          setReports(data.reports);
        } else if (activeTab === 'words') {
          const data = await apiRequest<{ words: BannedWordItem[] }>('/admin/words', {
            token: authToken,
          });
          setWords(data.words);
        } else if (activeTab === 'audit') {
          const data = await apiRequest<{ logs: AuditLogItem[] }>('/admin/audit', {
            token: authToken,
          });
          setAuditLogs(data.logs);
        }
      } catch (err) {
        handleAuthError(err);
      }
    },
    [handleAuthError],
  );

  useEffect(() => {
    if (token) {
      void loadTabData(tab, token);
    }
  }, [token, tab, loadTabData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{ adminToken: string }>('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, totp }),
      });
      try {
        window.sessionStorage.setItem(ADMIN_TOKEN_KEY, res.adminToken);
      } catch {
        // Ignore
      }
      setToken(res.adminToken);
      setPassword('');
      setTotp('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setLoggingIn(false);
    }
  };

  if (!token) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center px-4">
        <section className="w-full max-w-sm rounded-3xl border border-surface-border bg-surface p-7 shadow-xl">
          <h1 className="font-display text-2xl font-bold">Admin Sign In</h1>
          <p className="mt-1 text-xs text-surface-muted">
            Allowlisted email, password, and authenticator code required.
          </p>

          <form onSubmit={(e) => void handleLogin(e)} className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="admin-email" className="mb-1 block text-xs text-surface-muted">
                Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-surface-border bg-surface-alt px-3.5 text-sm focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="admin-pass" className="mb-1 block text-xs text-surface-muted">
                Password
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-surface-border bg-surface-alt px-3.5 text-sm focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="admin-totp" className="mb-1 block text-xs text-surface-muted">
                Authenticator code (6 digits)
              </label>
              <input
                id="admin-totp"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                required
                maxLength={6}
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-surface-border bg-surface-alt px-3.5 text-sm tracking-widest focus:border-brand-primary focus:outline-none"
              />
            </div>

            {loginError && (
              <p className="text-xs font-medium text-brand-danger" role="alert">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="min-h-[46px] w-full rounded-full bg-brand-primary px-5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              {loggingIn ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </section>
      </main>
    );
  }

  const updateReport = async (id: string, status: 'actioned' | 'dismissed') => {
    try {
      await apiRequest(`/admin/reports/${id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ status }),
      });
      setNotice(`Report #${id} marked ${status}.`);
      await loadTabData('reports', token);
    } catch (err) {
      handleAuthError(err);
    }
  };

  const banUser = async (userId: string, reason?: string, durationHours?: number | null) => {
    try {
      await apiRequest('/admin/bans', {
        method: 'POST',
        token,
        body: JSON.stringify({ userId, reason, durationHours }),
      });
      setNotice(`Banned user ${userId.slice(0, 8)}…`);
      if (lookedUpUser?.id === userId) {
        await handleLookupUser(userId);
      }
    } catch (err) {
      handleAuthError(err);
    }
  };

  const revokeBan = async (banId: string) => {
    try {
      await apiRequest(`/admin/bans/${banId}`, {
        method: 'DELETE',
        token,
      });
      setNotice(`Ban #${banId} revoked.`);
      if (lookedUpUser) {
        await handleLookupUser(lookedUpUser.id);
      }
    } catch (err) {
      handleAuthError(err);
    }
  };

  const handleLookupUser = async (idToFind: string) => {
    try {
      const data = await apiRequest<{ user: UserLookup }>(`/admin/users/${idToFind.trim()}`, {
        token,
      });
      setLookedUpUser(data.user);
      setNotice(null);
    } catch (err) {
      setLookedUpUser(null);
      handleAuthError(err);
    }
  };

  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/admin/words', {
        method: 'POST',
        token,
        body: JSON.stringify({ word: newWord, lang: newLang, severity: newSeverity }),
      });
      setNewWord('');
      setNotice('Word added and matcher reloaded.');
      await loadTabData('words', token);
    } catch (err) {
      handleAuthError(err);
    }
  };

  const handleDeleteWord = async (id: number) => {
    try {
      await apiRequest(`/admin/words/${id}`, { method: 'DELETE', token });
      setNotice('Word deleted and matcher reloaded.');
      await loadTabData('words', token);
    } catch (err) {
      handleAuthError(err);
    }
  };

  const handleReloadWords = async () => {
    try {
      const res = await apiRequest<{ count: number }>('/admin/words/reload', {
        method: 'POST',
        token,
      });
      setNotice(`Reloaded ${res.count} banned words into memory.`);
    } catch (err) {
      handleAuthError(err);
    }
  };

  return (
    <main className="mx-auto min-h-[100dvh] max-w-4xl px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface px-5 py-4 shadow-sm">
        <div>
          <h1 className="font-display text-xl font-bold">Moderation Admin</h1>
          <p className="text-xs text-surface-muted">IUBAT Strangers — Release 1</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="min-h-[40px] rounded-xl border border-surface-border bg-surface-alt px-4 text-xs font-semibold hover:brightness-110"
        >
          Sign out
        </button>
      </header>

      <nav aria-label="Admin sections" className="mt-4 flex flex-wrap gap-2">
        {(
          [
            ['overview', 'Overview'],
            ['reports', 'Reports'],
            ['users', 'Users & Bans'],
            ['words', 'Word List'],
            ['audit', 'Audit Log'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`min-h-[42px] rounded-xl px-4 text-sm font-semibold transition ${
              tab === key
                ? 'bg-brand-primary text-white'
                : 'border border-surface-border bg-surface text-surface-text hover:bg-surface-alt'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-surface-border bg-surface-alt px-4 py-2.5 text-xs font-medium text-brand-success"
        >
          {notice}
        </p>
      )}

      {tab === 'overview' && (
        <section className="mt-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-surface-text">Live &amp; All-Time Summary</h2>
            <button
              type="button"
              onClick={() => void loadTabData('overview', token)}
              className="min-h-[36px] rounded-xl border border-surface-border bg-surface px-3 text-xs font-semibold hover:bg-surface-alt"
            >
              Refresh
            </button>
          </div>

          {!stats ? (
            <p className="rounded-2xl border border-surface-border bg-surface p-6 text-center text-sm text-surface-muted">
              Loading metrics…
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[
                { label: 'Online now', value: stats.live.onlineNow, accent: true },
                { label: 'Searching now', value: stats.live.searchingNow },
                { label: 'Active chats now', value: stats.live.inChatNow },
                {
                  label: 'Total unique browsers',
                  value: stats.totalUniqueUsers,
                },
                {
                  label: 'Max active users (all-time)',
                  value: stats.allTimePeakOnline,
                  sub: `Today peak: ${stats.todayPeakOnline.toLocaleString()}`,
                },
                {
                  label: 'Messages delivered (till date)',
                  value: stats.totalMessagesDelivered,
                  sub: `Last 24h: ${stats.messagesLast24h.toLocaleString()}`,
                },
                {
                  label: 'Successful pairs (till date)',
                  value: stats.totalChatsStarted,
                  sub: `Ended: ${stats.totalChatsEnded.toLocaleString()}`,
                },
                {
                  label: 'Flagged messages',
                  value: stats.totalFlaggedMessages,
                },
                {
                  label: 'Reports / Active bans',
                  value: stats.openReports,
                  sub: `Total reports: ${stats.totalReportsFiled.toLocaleString()} · Bans: ${stats.activeBans.toLocaleString()}`,
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-2xl border border-surface-border bg-surface p-4 shadow-sm"
                >
                  <p className="text-xs text-surface-muted">{card.label}</p>
                  <p
                    className={`mt-1 font-display text-2xl font-bold ${
                      card.accent ? 'text-brand-success' : 'text-surface-text'
                    }`}
                  >
                    {card.value.toLocaleString()}
                  </p>
                  {card.sub && <p className="mt-1 text-[11px] text-surface-muted">{card.sub}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'reports' && (
        <section className="mt-4 space-y-3">
          {reports.length === 0 && (
            <p className="rounded-2xl border border-surface-border bg-surface p-6 text-center text-sm text-surface-muted">
              No reports found.
            </p>
          )}
          {reports.map((rep) => (
            <article
              key={rep.id}
              className="rounded-2xl border border-surface-border bg-surface p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold">Report #{rep.id}</span>
                  <span className="rounded-full bg-surface-alt px-2.5 py-0.5 font-medium">
                    {rep.reason}
                  </span>
                  <span className="rounded-full bg-surface-alt px-2.5 py-0.5 text-surface-muted">
                    {rep.status}
                  </span>
                  {rep.evidenceSource === 'client' && (
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-amber-400">
                      unverified client snapshot
                    </span>
                  )}
                </div>
                <span className="text-xs text-surface-muted">
                  Reported user: <code>{rep.reportedId}</code>
                </span>
              </div>

              {rep.note && <p className="mt-2 text-sm text-surface-text/90">Note: {rep.note}</p>}

              {Array.isArray(rep.evidence) && rep.evidence.length > 0 && (
                <div className="mt-3 max-h-48 space-y-1 overflow-y-auto rounded-xl border border-surface-border bg-surface-alt p-3 text-xs">
                  {rep.evidence.map((m, idx) => (
                    <div key={m.id ?? idx} className="flex gap-2">
                      <span className="shrink-0 font-mono text-surface-muted">
                        {(m.senderId ?? '?').slice(0, 8)}:
                      </span>
                      <span className={m.flagged ? 'text-brand-danger' : 'text-surface-text'}>
                        {m.text}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void updateReport(rep.id, 'dismissed')}
                  className="min-h-[38px] rounded-xl border border-surface-border bg-surface-alt px-3 text-xs font-semibold"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  onClick={() => void updateReport(rep.id, 'actioned')}
                  className="min-h-[38px] rounded-xl bg-brand-primary px-3 text-xs font-semibold text-white"
                >
                  Mark actioned
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void banUser(rep.reportedId, `Report #${rep.id}: ${rep.reason}`, null)
                  }
                  className="min-h-[38px] rounded-xl bg-brand-danger px-3 text-xs font-semibold text-white"
                >
                  Ban reported user
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {tab === 'users' && (
        <section className="mt-4 space-y-4 rounded-2xl border border-surface-border bg-surface p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleLookupUser(lookupId);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              required
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              placeholder="User UUID"
              className="min-h-[44px] flex-1 rounded-xl border border-surface-border bg-surface-alt px-3.5 text-sm"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-brand-primary px-5 text-sm font-semibold text-white"
            >
              Look up
            </button>
          </form>

          {lookedUpUser && (
            <div className="space-y-4 border-t border-surface-border pt-4 text-sm">
              <div className="flex flex-wrap gap-4">
                <span>
                  Status: <strong>{lookedUpUser.status}</strong>
                </span>
                <span>
                  Strikes: <strong>{lookedUpUser.strikes}</strong>
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="Ban reason (optional)"
                  className="min-h-[40px] flex-1 rounded-xl border border-surface-border bg-surface-alt px-3 text-xs"
                />
                <input
                  type="number"
                  min="1"
                  value={banHours}
                  onChange={(e) => setBanHours(e.target.value)}
                  placeholder="Hours (blank = permanent)"
                  className="min-h-[40px] w-44 rounded-xl border border-surface-border bg-surface-alt px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    void banUser(
                      lookedUpUser.id,
                      banReason || undefined,
                      banHours ? Number(banHours) : null,
                    )
                  }
                  className="min-h-[40px] rounded-xl bg-brand-danger px-4 text-xs font-semibold text-white"
                >
                  Ban user
                </button>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase text-surface-muted">Ban history</h3>
                {lookedUpUser.bans.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl border border-surface-border bg-surface-alt px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold">Ban #{b.id}</span> · {b.reason || 'No reason'}{' '}
                      · {b.until ? `until ${b.until}` : 'Permanent'}
                      {b.revokedAt && <span className="ml-2 text-brand-success">(Revoked)</span>}
                    </div>
                    {!b.revokedAt && (
                      <button
                        type="button"
                        onClick={() => void revokeBan(b.id)}
                        className="rounded-lg bg-brand-primary px-3 py-1 font-semibold text-white"
                      >
                        Unban
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'words' && (
        <section className="mt-4 space-y-4 rounded-2xl border border-surface-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Banned Words ({words.length})</h2>
            <button
              type="button"
              onClick={() => void handleReloadWords()}
              className="min-h-[38px] rounded-xl border border-surface-border bg-surface-alt px-3 text-xs font-semibold"
            >
              Reload matcher
            </button>
          </div>

          <form onSubmit={(e) => void handleAddWord(e)} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={newWord}
              onChange={(e) => setNewWord(e.target.value)}
              placeholder="Word"
              className="min-h-[40px] flex-1 rounded-xl border border-surface-border bg-surface-alt px-3 text-sm"
            />
            <select
              value={newLang}
              onChange={(e) => setNewLang(e.target.value as WordLang)}
              className="min-h-[40px] rounded-xl border border-surface-border bg-surface-alt px-3 text-sm"
            >
              <option value="en">en</option>
              <option value="bn">bn</option>
              <option value="banglish">banglish</option>
            </select>
            <select
              value={newSeverity}
              onChange={(e) => setNewSeverity(Number(e.target.value) as WordSeverity)}
              className="min-h-[40px] rounded-xl border border-surface-border bg-surface-alt px-3 text-sm"
            >
              <option value={1}>Severity 1</option>
              <option value={2}>Severity 2</option>
              <option value={3}>Severity 3</option>
            </select>
            <button
              type="submit"
              className="min-h-[40px] rounded-xl bg-brand-primary px-4 text-xs font-semibold text-white"
            >
              Add word
            </button>
          </form>

          <div className="divide-y divide-surface-border rounded-xl border border-surface-border">
            {words.map((w) => (
              <div key={w.id} className="flex items-center justify-between px-3.5 py-2 text-xs">
                <div>
                  <strong>{w.word}</strong> · {w.lang} · severity {w.severity}
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteWord(w.id)}
                  className="text-brand-danger hover:underline"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'audit' && (
        <section className="mt-4 rounded-2xl border border-surface-border bg-surface p-5">
          <div className="divide-y divide-surface-border text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <strong>{log.action}</strong> {log.target ? `→ ${log.target}` : ''}
                </span>
                <span className="text-surface-muted">{log.createdAt}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
