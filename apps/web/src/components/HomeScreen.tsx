import { Link } from 'react-router-dom';
import { DEFAULT_APP_NAME } from '@iubat-strangers/shared';
import { LAST_SEEN_UPDATE_KEY, LATEST_UPDATE_DATE } from '../content/updates';
import { Footer } from './Footer';
import { LogoBadge } from './LogoBadge';
import { PennantBar } from './PennantBar';

interface HomeScreenProps {
  onlineCount: number;
  sessionReady: boolean;
  sessionError: string | null;
  onStart: () => void;
}

export function HomeScreen({ onlineCount, sessionReady, sessionError, onStart }: HomeScreenProps) {
  const hasUnreadUpdates = (() => {
    try {
      return window.localStorage.getItem(LAST_SEEN_UPDATE_KEY) !== LATEST_UPDATE_DATE;
    } catch {
      return false;
    }
  })();

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-between px-4 pt-10">
      <div className="my-auto w-full max-w-[440px]">
        <section className="overflow-hidden rounded-[28px] border border-surface-border bg-surface shadow-xl">
          <PennantBar />
          <div className="p-7 sm:p-8">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <LogoBadge />
                <span className="text-sm font-medium text-surface-muted">{DEFAULT_APP_NAME}</span>
              </div>
              <Link
                to="/updates"
                className="inline-flex items-center gap-1.5 rounded-full border border-surface-border bg-surface-alt px-3 py-1 text-xs font-medium text-surface-text transition hover:brightness-110"
              >
                {hasUnreadUpdates && (
                  <span
                    aria-label="New updates available"
                    className="h-2 w-2 rounded-full bg-brand-success"
                  />
                )}
                What&apos;s new
              </Link>
            </div>

            <h1 className="mt-6 font-display text-4xl font-bold leading-tight tracking-tight sm:text-[42px]">
              Talk to one random IUBAT student.
            </h1>

            <p className="mt-3 text-base text-surface-muted">Text only. No signup.</p>

            <div className="mt-5 flex items-center gap-2 text-sm" aria-live="polite">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-success" />
              <span className="font-semibold text-surface-text">
                {onlineCount.toLocaleString()}
              </span>
              <span className="text-surface-muted">
                {onlineCount === 1 ? 'student online now' : 'students online now'}
              </span>
            </div>

            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={onStart}
                disabled={!sessionReady}
                className="min-h-[52px] flex-1 rounded-full bg-brand-primary px-6 text-base font-semibold text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sessionReady ? 'Start chatting' : 'Connecting…'}
              </button>
              <button
                type="button"
                onClick={onStart}
                disabled={!sessionReady}
                aria-label="Go to Before you start"
                className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-brand-primary text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg
                  aria-hidden="true"
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14" />
                  <path d="m12 5 7 7-7 7" />
                </svg>
              </button>
            </div>

            {sessionError && (
              <p className="mt-3 text-center text-xs text-brand-danger" role="alert">
                {sessionError}
              </p>
            )}

            <div className="mt-7 border-t border-surface-border pt-6 text-center">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-surface-border bg-surface-alt px-3 py-1 text-xs font-medium text-brand-success">
                <svg
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                Zero history
              </div>

              <ul className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-surface-muted">
                <li className="inline-flex items-center gap-1">
                  <span className="text-brand-success">✓</span> No signup, no profile
                </li>
                <li className="inline-flex items-center gap-1">
                  <span className="text-brand-success">✓</span> Chats are temporary
                </li>
                <li className="inline-flex items-center gap-1">
                  <span className="text-brand-success">✓</span> Deleted when you leave
                </li>
              </ul>

              <p className="mt-3 text-xs leading-relaxed text-surface-muted">
                Stranger chats leave no history: a chat is deleted as soon as you both leave it.
                Only a reported chat is kept, for safety review. Friend chats keep your last 100
                messages. You must be 18 or older to use this site.
              </p>
            </div>
          </div>
        </section>
      </div>
      <Footer />
    </main>
  );
}
