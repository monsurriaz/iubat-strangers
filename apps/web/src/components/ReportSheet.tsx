import { useEffect, useState } from 'react';
import type { ReportReason } from '@iubat-strangers/shared';

const REASON_OPTIONS: ReadonlyArray<{ value: ReportReason; label: string }> = [
  { value: 'harassment_or_threats', label: 'Harassment or threats' },
  { value: 'sexual_content', label: 'Sexual content' },
  { value: 'hate_speech', label: 'Hate speech' },
  { value: 'spam_or_selling', label: 'Spam or selling' },
  { value: 'asking_for_personal_info', label: 'Asking for personal info' },
  { value: 'bot_or_ai', label: 'Bot or AI' },
  { value: 'other', label: 'Other' },
];

interface ReportSheetProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (reason: ReportReason, note: string) => Promise<void>;
  onBlockAndEnd: () => Promise<void>;
}

export function ReportSheet({ open, onClose, onSubmit, onBlockAndEnd }: ReportSheetProps) {
  const [reason, setReason] = useState<ReportReason>('harassment_or_threats');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason('harassment_or_threats');
    setNote('');
    setSubmitting(false);
    setSubmitted(false);
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(reason, note);
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-3xl border border-surface-border bg-surface p-6 shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-surface-border sm:hidden" />

        <h2 id="report-sheet-title" className="font-display text-lg font-bold text-surface-text">
          Report stranger
        </h2>

        {submitted ? (
          <div className="mt-4 space-y-4">
            <p className="rounded-2xl border border-surface-border bg-surface-alt px-4 py-3 text-sm text-brand-success">
              Thanks. We&apos;ll review it.
            </p>
            <button
              type="button"
              onClick={() => {
                void onBlockAndEnd().then(onClose);
              }}
              className="min-h-[44px] w-full rounded-2xl bg-brand-danger px-4 text-sm font-semibold text-white transition hover:brightness-110"
            >
              Block and end chat
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] w-full rounded-2xl border border-surface-border bg-surface-alt px-4 text-sm font-semibold text-surface-text transition hover:brightness-110"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="space-y-1.5" role="radiogroup" aria-label="Report reason">
              {REASON_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 text-sm transition ${
                    reason === opt.value
                      ? 'border-brand-primary bg-surface-alt font-medium text-surface-text'
                      : 'border-surface-border bg-transparent text-surface-text/90 hover:bg-surface-alt/50'
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={opt.value}
                    checked={reason === opt.value}
                    onChange={() => setReason(opt.value)}
                    className="h-4 w-4 accent-[#008100]"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            <div>
              <label
                htmlFor="report-note"
                className="mb-1.5 block text-xs font-medium text-surface-muted"
              >
                Additional details (optional)
              </label>
              <textarea
                id="report-note"
                rows={2}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Tell us what happened…"
                className="w-full resize-none rounded-2xl border border-surface-border bg-surface-alt px-3.5 py-2.5 text-sm text-surface-text placeholder:text-surface-muted focus:border-brand-primary focus:outline-none"
              />
            </div>

            {error && (
              <p className="text-xs font-medium text-brand-danger" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[44px] flex-1 rounded-2xl border border-surface-border bg-surface-alt px-4 text-sm font-semibold text-surface-text transition hover:brightness-110 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={submitting}
                className="min-h-[44px] flex-1 rounded-2xl bg-brand-danger px-4 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {submitting ? 'Submitting…' : 'Submit'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
