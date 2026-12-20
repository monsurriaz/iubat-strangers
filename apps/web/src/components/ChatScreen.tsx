import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CHAT_START_ANONYMOUS_NOTICE, MAX_MESSAGE_LENGTH } from '@iubat-strangers/shared';
import { LogoBadge } from './LogoBadge';
import { PennantBar } from './PennantBar';

export interface ChatMessageItem {
  clientId: string;
  serverId?: string;
  from: 'me' | 'stranger';
  text: string;
  flagged?: boolean;
  at: string;
  seen?: boolean;
}

export type ChatRoomStatus = 'active' | 'ended_self' | 'ended_partner';

interface ChatScreenProps {
  roomId: string;
  status: ChatRoomStatus;
  onlineCount: number;
  messages: ChatMessageItem[];
  partnerTyping: boolean;
  isDark: boolean;
  onSend: (text: string) => void;
  onTypingChange: (isTyping: boolean) => void;
  onNext: () => void;
  onEndChat: () => void;
  onBlock: () => void;
  onReportStub: () => void;
  onSaveStub: () => void;
  onToggleTheme: () => void;
  onHome: () => void;
  onNewChat: () => void;
  warningText: string | null;
}

export function ChatScreen({
  roomId,
  status,
  onlineCount,
  messages,
  partnerTyping,
  isDark,
  onSend,
  onTypingChange,
  onNext,
  onEndChat,
  onBlock,
  onReportStub,
  onSaveStub,
  onToggleTheme,
  onHome,
  onNewChat,
  warningText,
}: ChatScreenProps) {
  const [draft, setDraft] = useState('');
  const [confirmNext, setConfirmNext] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [showConnected, setShowConnected] = useState(true);

  const confirmTimerRef = useRef<number | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const isEnded = status !== 'active';

  // Clear local confirmation/menu and show brief "Connected" badge when room changes
  useEffect(() => {
    setConfirmNext(false);
    setMenuOpen(false);
    setDraft('');
    setRevealedIds({});
    setShowConnected(true);
    const timer = window.setTimeout(() => setShowConnected(false), 3_000);
    return () => window.clearTimeout(timer);
  }, [roomId]);

  // Auto-scroll to latest message or typing bubble
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, partnerTyping, status]);

  // Escape closes kebab menu and cancels "Sure?"
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setConfirmNext(false);
        if (confirmTimerRef.current) {
          window.clearTimeout(confirmTimerRef.current);
          confirmTimerRef.current = null;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close kebab menu on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const handleNextClick = () => {
    if (!confirmNext) {
      setConfirmNext(true);
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => {
        setConfirmNext(false);
        confirmTimerRef.current = null;
      }, 3_000);
      return;
    }

    if (confirmTimerRef.current) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmNext(false);
    onNext();
  };

  const handleSubmit = () => {
    if (isEnded) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setDraft('');
    onTypingChange(false);
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value.slice(0, MAX_MESSAGE_LENGTH));
    if (!isEnded) {
      onTypingChange(value.trim().length > 0);
    }
  };

  const headerTitle =
    status === 'ended_partner'
      ? 'Stranger left'
      : status === 'ended_self'
        ? 'Chat ended'
        : partnerTyping
          ? 'Stranger is typing...'
          : 'Chatting with a stranger';

  const lastMyMessageIndex = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.from === 'me') return i;
    }
    return -1;
  })();

  return (
    <div className="mx-auto flex h-[100dvh] w-full max-w-[660px] flex-col px-3 pb-3 pt-3">
      {/* Header pill */}
      <header className="relative z-20 shrink-0 rounded-2xl border border-surface-border bg-surface shadow-sm">
        <div className="overflow-hidden rounded-t-2xl">
          <PennantBar />
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <LogoBadge size="sm" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-surface-text">{headerTitle}</h1>
              <p
                className="flex items-center gap-1.5 text-xs text-surface-muted"
                aria-live="polite"
              >
                <span className="h-2 w-2 rounded-full bg-brand-success" />
                <span className="font-medium text-surface-text">
                  {onlineCount.toLocaleString()}
                </span>
                <span>online</span>
              </p>
            </div>
          </div>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Chat menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex h-11 w-11 items-center justify-center rounded-full text-surface-muted transition hover:bg-surface-alt hover:text-surface-text focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success"
            >
              <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="12" cy="19" r="2" />
              </svg>
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-12 z-30 w-52 overflow-hidden rounded-2xl border border-surface-border bg-surface p-1.5 shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={isEnded}
                  onClick={() => {
                    setMenuOpen(false);
                    onEndChat();
                  }}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm font-medium text-surface-text transition hover:bg-surface-alt disabled:opacity-40"
                >
                  End chat
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onReportStub();
                  }}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm font-medium text-brand-danger transition hover:bg-surface-alt"
                >
                  Report
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onBlock();
                  }}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm font-medium text-brand-danger transition hover:bg-surface-alt"
                >
                  Block
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSaveStub();
                  }}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm font-medium text-surface-text transition hover:bg-surface-alt"
                >
                  Save message
                </button>
                <div className="my-1 border-t border-surface-border" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleTheme();
                    setMenuOpen(false);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-sm font-medium text-surface-text transition hover:bg-surface-alt"
                >
                  <span>Dark mode</span>
                  <span
                    className={`inline-flex h-5 w-9 items-center rounded-full px-0.5 transition ${
                      isDark ? 'bg-brand-primary justify-end' : 'bg-surface-border justify-start'
                    }`}
                  >
                    <span className="h-4 w-4 rounded-full bg-white" />
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Message list */}
      <main
        className="flex-1 space-y-2.5 overflow-y-auto px-1 py-4"
        aria-live="polite"
        aria-relevant="additions"
      >
        <div className="space-y-1 pb-2 text-center text-xs text-surface-muted">
          {showConnected && <p className="font-semibold text-brand-success">Connected</p>}
          <p>You&apos;re chatting with a random IUBAT student. Say hi!</p>
          <p>{CHAT_START_ANONYMOUS_NOTICE}</p>
        </div>

        {messages.map((msg, idx) => {
          const isMe = msg.from === 'me';
          const showReceipt = isMe && idx === lastMyMessageIndex && Boolean(msg.serverId);
          const isBlurredForReceiver = !isMe && Boolean(msg.flagged);
          const isRevealed = Boolean(revealedIds[msg.clientId]);

          return (
            <div
              key={msg.clientId}
              className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
            >
              {isBlurredForReceiver ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedIds((prev) => ({ ...prev, [msg.clientId]: !isRevealed }))
                    }
                    aria-label={isRevealed ? 'Hide offensive message' : 'Reveal offensive message'}
                    className={`max-w-[82%] whitespace-pre-wrap break-words rounded-[18px] rounded-bl-sm border px-4 py-2.5 text-left text-sm leading-relaxed transition ${
                      isRevealed
                        ? 'border-brand-danger/35 bg-surface-alt text-surface-text'
                        : 'border-surface-border bg-surface-alt text-surface-text hover:border-brand-danger/40'
                    }`}
                  >
                    <span
                      className={`inline-block transition-all duration-200 ${
                        isRevealed ? 'blur-0' : 'select-none opacity-80 blur-[5px]'
                      }`}
                    >
                      {msg.text}
                    </span>
                  </button>
                  <div className="mt-1 flex items-center gap-2 px-1 text-[11px]">
                    {!isRevealed ? (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [msg.clientId]: true }))
                        }
                        className="font-medium text-brand-danger/90 hover:underline"
                      >
                        Hidden: offensive language. Tap to view.
                      </button>
                    ) : (
                      <>
                        <span className="font-medium text-brand-danger">Offensive language</span>
                        <span className="text-surface-muted">·</span>
                        <button
                          type="button"
                          onClick={onReportStub}
                          className="font-semibold text-brand-danger underline hover:opacity-80"
                        >
                          Report
                        </button>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div
                  className={`max-w-[82%] whitespace-pre-wrap break-words rounded-[18px] px-4 py-2.5 text-sm leading-relaxed ${
                    isMe
                      ? 'rounded-br-sm bg-brand-primary text-white'
                      : 'rounded-bl-sm border border-surface-border bg-surface-alt text-surface-text'
                  }`}
                >
                  {msg.text}
                </div>
              )}

              {isMe && msg.flagged && (
                <span className="mt-1 px-1 text-[11px] font-medium text-brand-danger">
                  Offensive language detected. Please keep it respectful.
                </span>
              )}

              {showReceipt && (
                <span
                  className={`mt-1 px-1 text-[11px] font-medium ${
                    msg.seen ? 'text-brand-success' : 'text-surface-muted'
                  }`}
                >
                  {msg.seen ? 'Seen' : 'Sent'}
                </span>
              )}
            </div>
          );
        })}

        {warningText && (
          <p className="text-center text-xs font-medium text-brand-danger" role="alert">
            {warningText}
          </p>
        )}

        {status === 'ended_partner' && (
          <p className="pt-3 text-center text-sm font-semibold text-brand-danger">
            Stranger left the chat.
          </p>
        )}

        {status !== 'active' && (
          <div className="mx-auto mt-4 w-full max-w-[300px] rounded-3xl border border-surface-border bg-surface p-5 text-center shadow-lg">
            <p className="text-sm font-semibold text-surface-text">
              Chat over. Talk to someone new?
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              <button
                type="button"
                onClick={onHome}
                className="min-h-[44px] flex-1 rounded-2xl border border-surface-border bg-surface-alt px-4 text-sm font-semibold text-surface-text transition hover:brightness-110"
              >
                Home
              </button>
              <button
                type="button"
                onClick={onNewChat}
                className="min-h-[44px] flex-1 rounded-2xl bg-brand-primary px-4 text-sm font-semibold text-white transition hover:brightness-110"
              >
                New chat
              </button>
            </div>
          </div>
        )}

        <div ref={listEndRef} />
      </main>

      {/* Typing bubble directly above input pill */}
      {partnerTyping && status === 'active' && (
        <div className="px-2 pb-1.5 text-xs text-surface-muted" aria-live="polite">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-surface-muted [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-surface-muted [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-surface-muted" />
            </span>
            Stranger is typing
          </span>
        </div>
      )}

      {/* Input bar pill */}
      <footer className="shrink-0">
        <div className="flex items-end gap-2 rounded-full border border-surface-border bg-surface p-1.5 shadow-sm">
          <button
            type="button"
            onClick={handleNextClick}
            className={`min-h-[44px] shrink-0 rounded-full px-5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success ${
              confirmNext
                ? 'bg-brand-danger text-white'
                : 'bg-surface-text text-surface-bg hover:opacity-90'
            }`}
          >
            {confirmNext ? 'Sure?' : 'Next'}
          </button>

          <textarea
            rows={1}
            value={draft}
            disabled={isEnded}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={isEnded ? 'Chat ended' : 'Type a message'}
            aria-label="Message input"
            className="max-h-28 min-h-[44px] flex-1 resize-none bg-transparent px-2 py-2.5 text-sm text-surface-text placeholder:text-surface-muted focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />

          <button
            type="button"
            onClick={handleSubmit}
            disabled={isEnded || draft.trim().length === 0}
            aria-label="Send message"
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-brand-primary text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success disabled:cursor-not-allowed disabled:opacity-40"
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
              <path d="m22 2-7 20-4-9-9-4Z" />
              <path d="M22 2 11 13" />
            </svg>
          </button>
        </div>
      </footer>
    </div>
  );
}
