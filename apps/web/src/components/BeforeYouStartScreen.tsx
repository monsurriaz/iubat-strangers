import { useState } from 'react';
import { Link } from 'react-router-dom';
import { TurnstileWidget } from './TurnstileWidget';

const RULES = [
  { tag: 'AGE 18', text: 'You must be 18 or older. If you are younger, please leave.' },
  { tag: 'RESPECT', text: 'No harassment, threats, bullying or hate.' },
  { tag: 'CLEAN', text: 'No sexual content. Do not send or ask for it.' },
  { tag: 'PRIVATE', text: 'No phone numbers, links or social media.' },
  { tag: 'NO ADS', text: 'No promoting, selling or scams. Nothing illegal.' },
  { tag: 'HUMANS ONLY', text: 'No bots or AI agents chatting for you.' },
  { tag: 'REPORT', text: 'Report rule breakers. We review and ban them.' },
] as const;

interface BeforeYouStartScreenProps {
  theme: 'light' | 'dark';
  hasCachedPass: boolean;
  onBack: () => void;
  onProceed: (turnstileToken: string | undefined) => void;
  errorMessage: string | null;
}

export function BeforeYouStartScreen({
  theme,
  hasCachedPass,
  onBack,
  onProceed,
  errorMessage,
}: BeforeYouStartScreenProps) {
  const [ageAccepted, setAgeAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);

  const canStart = ageAccepted && (hasCachedPass || Boolean(turnstileToken));

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center px-4 py-8">
      <section className="w-full max-w-[460px]">
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to home"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-surface-border bg-surface text-surface-text transition hover:bg-surface-alt focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success"
          >
            <svg
              aria-hidden="true"
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <h1 className="font-display text-2xl font-bold tracking-tight">Before you start</h1>
        </div>

        <div className="rounded-3xl border border-surface-border bg-surface p-5 shadow-lg">
          <ul className="space-y-3">
            {RULES.map((rule) => (
              <li key={rule.tag} className="flex items-start gap-3 text-sm leading-snug">
                <span className="mt-0.5 shrink-0 rounded-md bg-surface-alt px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-success">
                  {rule.tag}
                </span>
                <span className="text-surface-text/90">{rule.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-3 px-1 text-xs text-surface-muted">
          Chats are deleted when they end. Reported chats are saved so we can review them.
        </p>

        <label className="mt-4 flex min-h-[48px] cursor-pointer items-start gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-sm">
          <input
            type="checkbox"
            checked={ageAccepted}
            onChange={(e) => setAgeAccepted(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#008100]"
          />
          <span>
            I am <strong>18 or older</strong> and agree to the rules,{' '}
            <Link
              to="/terms"
              target="_blank"
              className="font-semibold text-brand-primary-text underline"
            >
              Terms
            </Link>{' '}
            and{' '}
            <Link
              to="/privacy"
              target="_blank"
              className="font-semibold text-brand-primary-text underline"
            >
              Privacy Policy
            </Link>
            .
          </span>
        </label>

        {!hasCachedPass && (
          <div className="mt-4">
            <TurnstileWidget theme={theme} onToken={setTurnstileToken} />
          </div>
        )}

        {errorMessage && (
          <p className="mt-3 text-center text-xs text-brand-danger" role="alert">
            {errorMessage}
          </p>
        )}

        <button
          type="button"
          disabled={!canStart}
          onClick={() => onProceed(turnstileToken ?? undefined)}
          className="mt-4 min-h-[52px] w-full rounded-full bg-brand-primary px-6 text-base font-semibold text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success focus-visible:ring-offset-2 focus-visible:ring-offset-surface-bg disabled:cursor-not-allowed disabled:opacity-45"
        >
          Start chatting
        </button>
      </section>
    </main>
  );
}
