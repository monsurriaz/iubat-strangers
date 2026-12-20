import { useEffect, useState } from 'react';
import { DEFAULT_APP_NAME, type HealthResponse } from '@iubat-strangers/shared';

type HealthState =
  { kind: 'loading' } | { kind: 'ok'; data: HealthResponse } | { kind: 'error'; message: string };

export function App() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    fetch('/health')
      .then(async (res) => {
        const body = (await res.json()) as HealthResponse;
        if (!active) return;
        if (res.ok && body.status === 'ok') {
          setHealth({ kind: 'ok', data: body });
        } else {
          setHealth({ kind: 'error', message: `Database status: ${body.db}` });
        }
      })
      .catch(() => {
        if (active) {
          setHealth({ kind: 'error', message: 'Unable to reach /health endpoint.' });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6">
      <section className="w-full max-w-md rounded-3xl border border-surface-border bg-surface p-8 text-center shadow-lg">
        {/* Neutral placeholder until real logo files are placed in apps/web/src/assets/ */}
        <div aria-hidden="true" className="mx-auto mb-5 h-14 w-14 rounded-full bg-brand-primary" />

        <p className="text-xs font-medium uppercase tracking-widest text-surface-muted">
          {DEFAULT_APP_NAME}
        </p>
        <h1 className="mt-2 font-display text-2xl font-bold tracking-tight">Foundation Ready</h1>
        <p className="mt-2 text-sm text-surface-muted">
          Anonymous, text-only random chat for IUBAT students.
        </p>

        <div
          aria-live="polite"
          className="mt-6 rounded-2xl border border-surface-border bg-surface-alt px-4 py-3 text-sm"
        >
          {health.kind === 'loading' && (
            <span className="text-surface-muted">Checking server health…</span>
          )}
          {health.kind === 'ok' && (
            <span className="inline-flex items-center gap-2 text-brand-success">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-success" />
              API &amp; Database OK
            </span>
          )}
          {health.kind === 'error' && (
            <span className="inline-flex items-center gap-2 text-brand-danger">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-danger" />
              {health.message}
            </span>
          )}
        </div>
      </section>
    </main>
  );
}
