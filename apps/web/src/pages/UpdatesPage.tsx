import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { DEFAULT_APP_NAME } from '@iubat-strangers/shared';
import { Footer } from '../components/Footer';
import { LogoBadge } from '../components/LogoBadge';
import { PennantBar } from '../components/PennantBar';
import {
  LATEST_UPDATE_DATE,
  LAST_SEEN_UPDATE_KEY,
  UPDATES,
  type UpdateLabel,
} from '../content/updates';

const LABEL_COLORS: Record<UpdateLabel, string> = {
  New: 'bg-brand-primary text-white',
  Better: 'bg-sky-600 text-white',
  Fix: 'bg-amber-600 text-white',
  Safety: 'bg-brand-accent text-white',
  Privacy: 'bg-emerald-700 text-white',
};

export function UpdatesPage() {
  useEffect(() => {
    try {
      if (LATEST_UPDATE_DATE) {
        window.localStorage.setItem(LAST_SEEN_UPDATE_KEY, LATEST_UPDATE_DATE);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-[680px] flex-col justify-between px-4 py-8">
      <div>
        <div className="mb-5 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-surface-border bg-surface px-4 text-sm font-medium text-surface-text transition hover:bg-surface-alt focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success"
          >
            <span aria-hidden="true">←</span> Back to Home
          </Link>
          <div className="flex items-center gap-2.5">
            <LogoBadge size="sm" />
            <span className="text-xs font-medium text-surface-muted">{DEFAULT_APP_NAME}</span>
          </div>
        </div>

        <section className="overflow-hidden rounded-[28px] border border-surface-border bg-surface shadow-xl">
          <PennantBar />
          <div className="p-6 sm:p-8">
            <h1 className="font-display text-3xl font-bold tracking-tight">Updates</h1>
            <p className="mt-1 text-sm text-surface-muted">
              What&apos;s new in {DEFAULT_APP_NAME}.
            </p>

            {/* Date jump links */}
            <nav aria-label="Release dates" className="mt-4 flex flex-wrap gap-2">
              {UPDATES.map((rel) => (
                <a
                  key={rel.date}
                  href={`#release-${rel.date}`}
                  className="rounded-full border border-surface-border bg-surface-alt px-3 py-1 text-xs font-medium text-surface-text hover:brightness-110"
                >
                  {rel.date}
                </a>
              ))}
            </nav>

            <div className="mt-6 space-y-8">
              {UPDATES.map((release, relIdx) => (
                <section key={release.date} id={`release-${release.date}`} className="space-y-4">
                  <div className="flex items-center gap-2.5 border-b border-surface-border pb-2">
                    <h2 className="font-display text-lg font-bold">{release.date}</h2>
                    {relIdx === 0 && (
                      <span className="rounded-full bg-brand-success/20 px-2.5 py-0.5 text-[11px] font-semibold text-brand-success">
                        Latest
                      </span>
                    )}
                  </div>

                  <div className="space-y-4">
                    {release.items.map((item) => (
                      <div
                        key={item.title}
                        className="rounded-2xl border border-surface-border bg-surface-alt p-4"
                      >
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${LABEL_COLORS[item.label]}`}
                        >
                          {item.label}
                        </span>
                        <h3 className="mt-2 text-base font-semibold text-surface-text">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-surface-muted">
                          {item.body}
                        </p>
                        {item.tip && (
                          <p className="mt-2 text-xs text-surface-text/80">
                            <strong>Tip:</strong> {item.tip}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </section>
      </div>
      <Footer />
    </main>
  );
}
