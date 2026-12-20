interface SearchingScreenProps {
  onlineCount: number;
  onCancel: () => void;
}

export function SearchingScreen({ onlineCount, onCancel }: SearchingScreenProps) {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center px-4">
      <section className="w-full max-w-[400px] rounded-[28px] border border-surface-border bg-surface p-8 text-center shadow-xl">
        <div className="mx-auto flex items-center justify-center gap-2" aria-hidden="true">
          <span className="h-3 w-3 animate-bounce rounded-full bg-brand-success [animation-delay:-0.2s]" />
          <span className="h-3 w-3 animate-bounce rounded-full bg-brand-success [animation-delay:-0.1s]" />
          <span className="h-3 w-3 animate-bounce rounded-full bg-brand-success" />
        </div>

        <h1 className="mt-5 font-display text-2xl font-bold tracking-tight" aria-live="polite">
          Looking for someone…
        </h1>

        <p className="mt-2 inline-flex items-center gap-2 text-sm text-surface-muted">
          <span className="h-2 w-2 rounded-full bg-brand-success" />
          {onlineCount.toLocaleString()} {onlineCount === 1 ? 'student' : 'students'} online
        </p>

        <button
          type="button"
          onClick={onCancel}
          className="mt-6 min-h-[44px] w-full rounded-full border border-surface-border bg-surface-alt px-6 text-sm font-semibold text-surface-text transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success"
        >
          Cancel
        </button>
      </section>
    </main>
  );
}
