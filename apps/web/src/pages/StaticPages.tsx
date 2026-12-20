import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DEFAULT_APP_NAME } from '@iubat-strangers/shared';
import { apiRequest } from '../lib/api';
import { Footer } from '../components/Footer';
import { LogoBadge } from '../components/LogoBadge';
import { PennantBar } from '../components/PennantBar';

function StaticShell({ title, children }: { title: string; children: ReactNode }) {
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

        <article className="overflow-hidden rounded-[28px] border border-surface-border bg-surface shadow-xl">
          <PennantBar />
          <div className="space-y-4 p-6 sm:p-8">
            <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
            <div className="space-y-4 text-sm leading-relaxed text-surface-text/90">{children}</div>
          </div>
        </article>
      </div>
      <Footer />
    </main>
  );
}

export function AboutPage() {
  return (
    <StaticShell title={`About ${DEFAULT_APP_NAME}`}>
      <p>
        <strong>{DEFAULT_APP_NAME}</strong> is a free, anonymous, text-only one-to-one chat web app
        made for IUBAT students. Press <strong>Start chatting</strong> to meet another online
        student without creating an account or sharing a profile.
      </p>
      <p>
        Built with privacy and campus safety first: stranger chats leave zero history in our
        database, offensive messages are automatically blurred for the receiver, and you can report
        or block anyone at any time.
      </p>
      <p className="text-xs text-surface-muted">
        Note: Current guest access does not verify university enrollment; anyone on the site is
        anonymous.
      </p>
    </StaticShell>
  );
}

export function HelpPage() {
  return (
    <StaticShell title="Help & Safety">
      <h2 className="font-display text-lg font-bold text-surface-text">How chatting works</h2>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>Next (two clicks):</strong> Click <strong>Next</strong> once (turns red{' '}
          <em>&ldquo;Sure?&rdquo;</em>), then click again within 3 seconds to end the current chat
          and search for someone new.
        </li>
        <li>
          <strong>Offensive language:</strong> Flagged messages are blurred for the receiver. Tap a
          blurred bubble to reveal it and optionally report it.
        </li>
        <li>
          <strong>Report &amp; Block:</strong> Open the menu (⋮) in the top right of the chat header
          to report or permanently block the stranger from matching with you again.
        </li>
      </ul>

      <h2 className="pt-2 font-display text-lg font-bold text-surface-text">
        Student support &amp; counseling
      </h2>
      <p>
        Chats here are peer-to-peer and are <strong>not</strong> professional mental-health or
        crisis support. If you are going through a difficult time, please reach out to{' '}
        <a
          href="https://iubat.edu/student-counseling/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-brand-primary-text underline"
        >
          IUBAT Student Counseling
        </a>{' '}
        for confidential support.
      </p>
    </StaticShell>
  );
}

export function FeedbackPage() {
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('sending');
    setErrorMsg(null);
    try {
      await apiRequest('/feedback', {
        method: 'POST',
        body: JSON.stringify({
          message,
          ...(contact.trim() ? { contact: contact.trim() } : {}),
        }),
      });
      setStatus('sent');
      setMessage('');
      setContact('');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send feedback.');
    }
  };

  return (
    <StaticShell title="Send Feedback">
      <p>
        Found a bug or have an idea to improve {DEFAULT_APP_NAME}? Let us know below. Please do not
        include sensitive personal information.
      </p>

      {status === 'sent' ? (
        <div className="rounded-2xl border border-surface-border bg-surface-alt p-4 text-brand-success">
          Thanks for your feedback! We read every submission.
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="fb-msg" className="mb-1.5 block text-xs font-medium text-surface-muted">
              Your feedback
            </label>
            <textarea
              id="fb-msg"
              required
              minLength={3}
              maxLength={1500}
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your suggestion or bug report…"
              className="w-full rounded-2xl border border-surface-border bg-surface-alt px-4 py-3 text-sm text-surface-text placeholder:text-surface-muted focus:border-brand-primary focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="fb-contact"
              className="mb-1.5 block text-xs font-medium text-surface-muted"
            >
              Contact (optional)
            </label>
            <input
              id="fb-contact"
              type="text"
              maxLength={150}
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Email or handle if you want a reply"
              className="min-h-[44px] w-full rounded-2xl border border-surface-border bg-surface-alt px-4 text-sm text-surface-text placeholder:text-surface-muted focus:border-brand-primary focus:outline-none"
            />
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-brand-danger" role="alert">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={status === 'sending' || message.trim().length < 3}
            className="min-h-[48px] w-full rounded-full bg-brand-primary px-6 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {status === 'sending' ? 'Sending…' : 'Send feedback'}
          </button>
        </form>
      )}
    </StaticShell>
  );
}

export function TermsPage() {
  return (
    <StaticShell title="Terms of Use">
      <p>By using {DEFAULT_APP_NAME}, you agree to these rules:</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>18+ only:</strong> You must be at least 18 years old to use this service.
        </li>
        <li>
          <strong>Respectful conduct:</strong> No harassment, threats, hate speech, bullying,
          impersonation, or sexual content.
        </li>
        <li>
          <strong>No spam or bots:</strong> Do not advertise, sell, scam, or run automated bots or
          AI agents.
        </li>
        <li>
          <strong>No personal info:</strong> Do not share phone numbers, social media handles, or
          private information of yourself or others.
        </li>
        <li>
          <strong>Moderation:</strong> Repeated flagged messages trigger automatic cooldowns.
          Administrators may temporarily or permanently ban accounts that violate these rules.
        </li>
      </ul>
    </StaticShell>
  );
}

export function PrivacyPage() {
  return (
    <StaticShell title="Privacy Policy">
      <p>
        We designed {DEFAULT_APP_NAME} to collect as little data as possible. Here is exactly what
        happens when you use the site:
      </p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>Anonymous by default:</strong> Strangers are anonymous to each other. Your browser
          receives a random guest ID and a backup code; only a SHA-256 hash of that backup code is
          stored on our server.
        </li>
        <li>
          <strong>Stranger chats are not stored:</strong> Messages are relayed through our server in
          RAM in real time and are never written to our database or log files. Reloading or leaving
          clears them from your browser.
        </li>
        <li>
          <strong>Reported chats:</strong> While a stranger chat is active (and for a 60-second
          grace window after it ends), the server keeps up to the last 30 messages in RAM. If a chat
          is reported, that snapshot (or the reporter&apos;s snapshot if expired) is saved in our
          database so moderators can review it.
        </li>
        <li>
          <strong>Abuse &amp; rate limiting:</strong> IP addresses are never logged in plaintext;
          rate limiting uses an HMAC-SHA256 hash with a server secret.
        </li>
        <li>
          <strong>Human check:</strong> Cloudflare Turnstile is used before joining the queue to
          prevent automated bots.
        </li>
      </ul>
    </StaticShell>
  );
}
