import { useCallback, useEffect, useRef, useState } from 'react';
import { CLIENT_EVENTS, SERVER_EVENTS, type ReportReason } from '@iubat-strangers/shared';
import { BeforeYouStartScreen } from './components/BeforeYouStartScreen';
import { ChatScreen, type ChatMessageItem, type ChatRoomStatus } from './components/ChatScreen';
import { HomeScreen } from './components/HomeScreen';
import { ReportSheet } from './components/ReportSheet';
import { SearchingScreen } from './components/SearchingScreen';
import { useSocket } from './hooks/useSocket';
import { useTheme } from './hooks/useTheme';
import { apiRequest } from './lib/api';
import { ensureGuestSession } from './lib/session';

type Screen = 'home' | 'before_start' | 'searching' | 'chat';

const TURNSTILE_PASS_CACHE_MS = 10 * 60 * 1000;
const TYPING_THROTTLE_MS = 2_000;
const TYPING_IDLE_MS = 3_000;

function createClientId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function App() {
  const { theme, isDark, toggleTheme } = useTheme();

  const [screen, setScreen] = useState<Screen>('home');
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [warningText, setWarningText] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [turnstilePassedUntil, setTurnstilePassedUntil] = useState<number>(0);

  // Stranger chat state lives ONLY in React memory (reloading clears everything).
  const [roomId, setRoomId] = useState<string | null>(null);
  const [chatStatus, setChatStatus] = useState<ChatRoomStatus>('active');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  const lastTypingEmitRef = useRef<number>(0);
  const typingSentActiveRef = useRef<boolean>(false);
  const typingIdleTimerRef = useRef<number | null>(null);
  const latestIncomingIdRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const warningTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2_800);
  }, []);

  const showWarning = useCallback((message: string) => {
    setWarningText(message);
    if (warningTimerRef.current) window.clearTimeout(warningTimerRef.current);
    warningTimerRef.current = window.setTimeout(() => setWarningText(null), 3_500);
  }, []);

  // Initialize or validate guest session on load
  useEffect(() => {
    let active = true;
    ensureGuestSession()
      .then((session) => {
        if (active) {
          setSessionToken(session.sessionToken);
          setUserId(session.userId);
          setSessionError(null);
        }
      })
      .catch(() => {
        if (active) {
          setSessionError('Unable to connect. Please refresh the page.');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const { socket, onlineCount } = useSocket(sessionToken);

  const resetChatMemory = useCallback(() => {
    setMessages([]);
    setPartnerTyping(false);
    setWarningText(null);
    latestIncomingIdRef.current = null;
    typingSentActiveRef.current = false;
    if (typingIdleTimerRef.current) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
  }, []);

  // Socket event bindings
  useEffect(() => {
    if (!socket) return;

    const onQueueSearching = () => {
      setQueueError(null);
      setScreen('searching');
    };

    const onMatchFound = (payload: { roomId: string }) => {
      resetChatMemory();
      setRoomId(payload.roomId);
      setChatStatus('active');
      setQueueError(null);
      setScreen('chat');
    };

    const onChatAck = (payload: { clientId: string; id: string; flagged: boolean }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.clientId === payload.clientId
            ? { ...m, serverId: payload.id, flagged: payload.flagged }
            : m,
        ),
      );
    };

    const onChatMessage = (payload: { id: string; text: string; flagged: boolean; at: string }) => {
      latestIncomingIdRef.current = payload.id;
      setPartnerTyping(false);
      setMessages((prev) => [
        ...prev,
        {
          clientId: payload.id,
          serverId: payload.id,
          from: 'stranger',
          text: payload.text,
          flagged: payload.flagged,
          at: payload.at,
        },
      ]);

      if (document.visibilityState === 'visible') {
        socket.emit(CLIENT_EVENTS.CHAT_SEEN, { upToId: payload.id });
      }
    };

    const onChatTyping = (payload: { isTyping: boolean }) => {
      setPartnerTyping(payload.isTyping);
    };

    const onChatSeen = (payload: { upToId: string }) => {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.serverId === payload.upToId);
        if (idx === -1) return prev;
        return prev.map((m, i) => (m.from === 'me' && i <= idx ? { ...m, seen: true } : m));
      });
    };

    const onPartnerLeft = () => {
      setPartnerTyping(false);
      setChatStatus('ended_partner');
    };

    const onChatWarning = (payload: { code: string; message: string }) => {
      if (payload.code === 'cooldown') {
        setQueueError(payload.message);
      }
      showWarning(payload.message);
    };

    const onError = (payload: { code: string; message: string }) => {
      if (payload.code === 'turnstile_failed' || payload.code === 'banned') {
        if (payload.code === 'turnstile_failed') {
          setTurnstilePassedUntil(0);
        }
        setQueueError(payload.message);
        setScreen('before_start');
        return;
      }
      if (payload.code === 'server_restarting') {
        showToast(payload.message);
        setScreen('home');
        return;
      }
      showWarning(payload.message);
    };

    socket.on(SERVER_EVENTS.QUEUE_SEARCHING, onQueueSearching);
    socket.on(SERVER_EVENTS.MATCH_FOUND, onMatchFound);
    socket.on(SERVER_EVENTS.CHAT_ACK, onChatAck);
    socket.on(SERVER_EVENTS.CHAT_MESSAGE, onChatMessage);
    socket.on(SERVER_EVENTS.CHAT_TYPING, onChatTyping);
    socket.on(SERVER_EVENTS.CHAT_SEEN, onChatSeen);
    socket.on(SERVER_EVENTS.CHAT_PARTNER_LEFT, onPartnerLeft);
    socket.on(SERVER_EVENTS.CHAT_WARNING, onChatWarning);
    socket.on(SERVER_EVENTS.ERROR, onError);

    return () => {
      socket.off(SERVER_EVENTS.QUEUE_SEARCHING, onQueueSearching);
      socket.off(SERVER_EVENTS.MATCH_FOUND, onMatchFound);
      socket.off(SERVER_EVENTS.CHAT_ACK, onChatAck);
      socket.off(SERVER_EVENTS.CHAT_MESSAGE, onChatMessage);
      socket.off(SERVER_EVENTS.CHAT_TYPING, onChatTyping);
      socket.off(SERVER_EVENTS.CHAT_SEEN, onChatSeen);
      socket.off(SERVER_EVENTS.CHAT_PARTNER_LEFT, onPartnerLeft);
      socket.off(SERVER_EVENTS.CHAT_WARNING, onChatWarning);
      socket.off(SERVER_EVENTS.ERROR, onError);
    };
  }, [socket, resetChatMemory, showToast, showWarning]);

  // Emit Seen when tab becomes visible again
  useEffect(() => {
    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        socket &&
        screen === 'chat' &&
        chatStatus === 'active' &&
        latestIncomingIdRef.current
      ) {
        socket.emit(CLIENT_EVENTS.CHAT_SEEN, { upToId: latestIncomingIdRef.current });
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [socket, screen, chatStatus]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (warningTimerRef.current) window.clearTimeout(warningTimerRef.current);
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
    };
  }, []);

  const hasCachedPass = Date.now() < turnstilePassedUntil;

  const startQueue = useCallback(
    (turnstileToken?: string) => {
      if (!socket) {
        setQueueError('Still connecting. Please try again in a second.');
        return;
      }
      if (turnstileToken) {
        setTurnstilePassedUntil(Date.now() + TURNSTILE_PASS_CACHE_MS);
      }
      setQueueError(null);
      socket.emit(CLIENT_EVENTS.QUEUE_JOIN, {
        ...(turnstileToken ? { turnstileToken } : {}),
      });
    },
    [socket],
  );

  const handleCancelSearch = useCallback(() => {
    socket?.emit(CLIENT_EVENTS.QUEUE_LEAVE);
    setScreen('home');
  }, [socket]);

  const handleSend = useCallback(
    (text: string) => {
      if (!socket || chatStatus !== 'active') return;
      const clientId = createClientId();
      setMessages((prev) => [
        ...prev,
        {
          clientId,
          from: 'me',
          text,
          at: new Date().toISOString(),
        },
      ]);
      socket.emit(CLIENT_EVENTS.CHAT_MESSAGE, { clientId, text });
    },
    [socket, chatStatus],
  );

  const handleTypingChange = useCallback(
    (isTyping: boolean) => {
      if (!socket || chatStatus !== 'active') return;

      if (typingIdleTimerRef.current) {
        window.clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }

      if (!isTyping) {
        if (typingSentActiveRef.current) {
          socket.emit(CLIENT_EVENTS.CHAT_TYPING, { isTyping: false });
          typingSentActiveRef.current = false;
        }
        return;
      }

      const nowMs = Date.now();
      if (!typingSentActiveRef.current || nowMs - lastTypingEmitRef.current >= TYPING_THROTTLE_MS) {
        socket.emit(CLIENT_EVENTS.CHAT_TYPING, { isTyping: true });
        typingSentActiveRef.current = true;
        lastTypingEmitRef.current = nowMs;
      }

      typingIdleTimerRef.current = window.setTimeout(() => {
        if (typingSentActiveRef.current) {
          socket.emit(CLIENT_EVENTS.CHAT_TYPING, { isTyping: false });
          typingSentActiveRef.current = false;
        }
      }, TYPING_IDLE_MS);
    },
    [socket, chatStatus],
  );

  const handleNext = useCallback(() => {
    if (socket && chatStatus === 'active') {
      socket.emit(CLIENT_EVENTS.CHAT_LEAVE, { reason: 'next' });
    }
    resetChatMemory();
    setRoomId(null);
    setChatStatus('active');
    if (Date.now() < turnstilePassedUntil) {
      startQueue();
    } else {
      setScreen('before_start');
    }
  }, [socket, chatStatus, resetChatMemory, turnstilePassedUntil, startQueue]);

  const handleEndChat = useCallback(() => {
    if (socket && chatStatus === 'active') {
      socket.emit(CLIENT_EVENTS.CHAT_LEAVE, { reason: 'end' });
    }
    setPartnerTyping(false);
    setChatStatus('ended_self');
  }, [socket, chatStatus]);

  const handleBlock = useCallback(async () => {
    if (!roomId || !sessionToken) return;
    try {
      await apiRequest('/blocks', {
        method: 'POST',
        token: sessionToken,
        body: JSON.stringify({ roomId }),
      });
      setPartnerTyping(false);
      setChatStatus('ended_self');
      showToast('Blocked');
    } catch {
      showWarning('Could not block this user right now.');
    }
  }, [roomId, sessionToken, showToast, showWarning]);

  const handleSubmitReport = useCallback(
    async (reason: ReportReason, note: string) => {
      if (!roomId || !sessionToken) {
        throw new Error('No active chat to report.');
      }
      const clientSnapshot = messages.slice(-30).map((m) => ({
        id: m.serverId ?? m.clientId,
        senderId: m.from === 'me' ? (userId ?? 'me') : 'stranger',
        text: m.text,
        flagged: Boolean(m.flagged),
        at: m.at,
      }));

      await apiRequest('/reports', {
        method: 'POST',
        token: sessionToken,
        body: JSON.stringify({
          context: 'stranger',
          roomId,
          reason,
          ...(note.trim() ? { note: note.trim() } : {}),
          clientSnapshot,
        }),
      });
      showToast("Thanks. We'll review it.");
    },
    [roomId, sessionToken, messages, userId, showToast],
  );

  const handleHome = useCallback(() => {
    if (socket && chatStatus === 'active' && screen === 'chat') {
      socket.emit(CLIENT_EVENTS.CHAT_LEAVE, { reason: 'end' });
    }
    resetChatMemory();
    setRoomId(null);
    setChatStatus('active');
    setScreen('home');
  }, [socket, chatStatus, screen, resetChatMemory]);

  const handleNewChat = useCallback(() => {
    resetChatMemory();
    setRoomId(null);
    setChatStatus('active');
    if (Date.now() < turnstilePassedUntil) {
      startQueue();
    } else {
      setScreen('before_start');
    }
  }, [resetChatMemory, turnstilePassedUntil, startQueue]);

  return (
    <div className="relative min-h-[100dvh]">
      {/* Top-right theme toggle on public/lobby screens (chat puts it inside kebab menu) */}
      {screen !== 'chat' && (
        <div className="fixed right-4 top-4 z-20">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-surface-border bg-surface text-surface-text shadow-sm transition hover:bg-surface-alt focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success"
          >
            {isDark ? (
              <svg
                aria-hidden="true"
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2" />
                <path d="M12 20v2" />
                <path d="m4.93 4.93 1.41 1.41" />
                <path d="m17.66 17.66 1.41 1.41" />
                <path d="M2 12h2" />
                <path d="M20 12h2" />
                <path d="m6.34 17.66-1.41 1.41" />
                <path d="m19.07 4.93-1.41 1.41" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
          </button>
        </div>
      )}

      {screen === 'home' && (
        <HomeScreen
          onlineCount={onlineCount}
          sessionReady={Boolean(sessionToken)}
          sessionError={sessionError}
          onStart={() => setScreen('before_start')}
        />
      )}

      {screen === 'before_start' && (
        <BeforeYouStartScreen
          theme={theme}
          hasCachedPass={hasCachedPass}
          onBack={() => setScreen('home')}
          onProceed={(token) => startQueue(token)}
          errorMessage={queueError}
        />
      )}

      {screen === 'searching' && (
        <SearchingScreen onlineCount={onlineCount} onCancel={handleCancelSearch} />
      )}

      {screen === 'chat' && roomId && (
        <ChatScreen
          roomId={roomId}
          status={chatStatus}
          onlineCount={onlineCount}
          messages={messages}
          partnerTyping={partnerTyping}
          isDark={isDark}
          onSend={handleSend}
          onTypingChange={handleTypingChange}
          onNext={handleNext}
          onEndChat={handleEndChat}
          onBlock={() => void handleBlock()}
          onReportStub={() => setReportOpen(true)}
          onSaveStub={() => showToast('Saving chats will be available soon.')}
          onToggleTheme={toggleTheme}
          onHome={handleHome}
          onNewChat={handleNewChat}
          warningText={warningText}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full border border-surface-border bg-surface px-5 py-2.5 text-sm font-medium text-surface-text shadow-xl"
        >
          {toast}
        </div>
      )}

      <ReportSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        onSubmit={handleSubmitReport}
        onBlockAndEnd={handleBlock}
      />
    </div>
  );
}
