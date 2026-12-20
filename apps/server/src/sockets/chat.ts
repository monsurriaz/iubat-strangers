import type http from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { z } from 'zod';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type ClientToServerEvents,
  type EvidenceSource,
  type ServerRestartingPayload,
  type ServerToClientEvents,
} from '@iubat-strangers/shared';
import type { AppConfig } from '../config.js';
import { logger } from '../logger.js';
import { InMemoryRateLimiter } from '../modules/auth/rateLimit.js';
import { verifyUserToken } from '../modules/auth/session.js';
import {
  TurnstilePassCache,
  createTurnstileVerifier,
  type TurnstileVerifier,
} from '../modules/auth/turnstile.js';
import { MatchQueue } from '../modules/matching/queue.js';
import type { MetricsCollector } from '../modules/metrics/counters.js';
import type { BlockStore } from '../modules/moderation/blocks.js';
import { containsPersonalInfo } from '../modules/moderation/nudges.js';
import { ProfanityMatcher } from '../modules/moderation/profanity.js';
import {
  createInMemoryModerationStore,
  type ModerationStore,
} from '../modules/moderation/strikes.js';
import type { BufferedMessage } from '../modules/rooms/ramBuffer.js';
import { StrangerRoomManager, type StrangerRoom } from '../modules/rooms/strangerRoom.js';

interface SocketData {
  userId: string;
}

type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const queueJoinSchema = z.object({
  turnstileToken: z.string().max(4096).optional(),
});

const chatMessageSchema = z.object({
  clientId: z.string().min(1).max(128),
  text: z.string(),
});

const chatTypingSchema = z.object({
  isTyping: z.boolean(),
});

const chatSeenSchema = z.object({
  upToId: z.string().min(1).max(160),
});

const chatLeaveSchema = z.object({
  reason: z.enum(['end', 'next']),
});

export interface AttachChatSocketsOptions {
  httpServer: http.Server;
  config: AppConfig;
  blockStore: BlockStore;
  moderationStore?: ModerationStore;
  profanityMatcher?: ProfanityMatcher;
  metrics?: MetricsCollector;
  isAcceptingQueueJoins: () => boolean;
  verifyTurnstile?: TurnstileVerifier;
  now?: () => number;
}

export interface RoomReportContext {
  reportedId: string;
  evidence: BufferedMessage[];
  evidenceSource: EvidenceSource;
}

export interface ChatRuntime {
  io: SocketIOServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  getOnlineCount: () => number;
  getRoomManager: () => StrangerRoomManager;
  getQueue: () => MatchQueue;
  blockByRoom: (blockerId: string, roomId: string) => Promise<{ blocked: boolean }>;
  getReportContextForRoom: (reporterId: string, roomId: string) => RoomReportContext | null;
  emitRestarting: (payload: ServerRestartingPayload) => void;
  close: () => Promise<void>;
}

interface RecentRoomRecord {
  userA: string;
  userB: string;
  bufferSnapshot: BufferedMessage[];
  expiresAt: number;
}

function formatRemainingWait(untilIso: string, nowMs: number): string {
  const remainingSec = Math.max(1, Math.ceil((new Date(untilIso).getTime() - nowMs) / 1000));
  if (remainingSec >= 60) {
    const mins = Math.ceil(remainingSec / 60);
    return `${mins} minute${mins === 1 ? '' : 's'}`;
  }
  return `${remainingSec} second${remainingSec === 1 ? '' : 's'}`;
}

export function attachChatSockets({
  httpServer,
  config,
  blockStore,
  moderationStore = createInMemoryModerationStore(config),
  profanityMatcher = new ProfanityMatcher([]),
  metrics,
  isAcceptingQueueJoins,
  verifyTurnstile = createTurnstileVerifier(config),
  now = () => Date.now(),
}: AttachChatSocketsOptions): ChatRuntime {
  const io = new SocketIOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
  >(httpServer, {
    cors: {
      origin: config.webOrigin,
      credentials: true,
    },
    pingInterval: config.socketPingIntervalMs,
    pingTimeout: config.socketPingTimeoutMs,
  });

  const queue = new MatchQueue();
  const rooms = new StrangerRoomManager();
  const onlineSocketsByUser = new Map<string, Set<string>>();
  const recentRooms = new Map<string, RecentRoomRecord>();
  const turnstileCache = new TurnstilePassCache(config.turnstilePassTtlMs, now);
  const queueJoinLimiter = new InMemoryRateLimiter(
    config.queueJoinRateLimitMax,
    config.queueJoinRateLimitWindowMs,
    now,
  );
  const msgLimiters = new Map<string, InMemoryRateLimiter>();

  const getOnlineCount = () => onlineSocketsByUser.size;

  const rememberRecentRoom = (room: StrangerRoom) => {
    recentRooms.set(room.roomId, {
      userA: room.a.userId,
      userB: room.b.userId,
      bufferSnapshot: room.ramBuffer.snapshot(),
      expiresAt: now() + Math.max(config.talkAgainWindowMs, 60_000),
    });
    room.ramBuffer.clear();
  };

  const cleanupRecentRooms = () => {
    const current = now();
    for (const [roomId, record] of recentRooms.entries()) {
      if (record.expiresAt <= current) {
        recentRooms.delete(roomId);
      }
    }
  };

  const endRoomAndNotifyPartner = (roomId: string, leavingUserId: string) => {
    const room = rooms.destroyRoom(roomId);
    if (!room) return null;
    metrics?.incChatEnded();
    rememberRecentRoom(room);
    const partner = rooms.getPartner(room, leavingUserId);
    if (partner) {
      io.to(partner.socketId).emit(SERVER_EVENTS.CHAT_PARTNER_LEFT);
    }
    return room;
  };

  const broadcastPresence = () => {
    io.emit(SERVER_EVENTS.PRESENCE_COUNT, { online: getOnlineCount() });
  };

  io.use((socket, next) => {
    const rawToken = socket.handshake.auth?.token;
    if (typeof rawToken !== 'string' || rawToken.length === 0) {
      next(new Error('Unauthorized'));
      return;
    }
    const claims = verifyUserToken(rawToken, config.jwtSecret, now());
    if (!claims) {
      next(new Error('Unauthorized'));
      return;
    }
    socket.data.userId = claims.sub;
    next();
  });

  const presenceTimer = setInterval(() => {
    broadcastPresence();
    cleanupRecentRooms();
  }, config.presenceBroadcastMs);
  presenceTimer.unref?.();

  const matcherTimer = setInterval(() => {
    if (!isAcceptingQueueJoins()) return;
    const pairs = queue.tick();
    for (const [u, v] of pairs) {
      const sockU = io.sockets.sockets.get(u.socketId);
      const sockV = io.sockets.sockets.get(v.socketId);
      if (!sockU || !sockV) {
        if (sockU) queue.enqueue(u);
        if (sockV) queue.enqueue(v);
        continue;
      }

      const room = rooms.createRoom(
        { userId: u.userId, socketId: u.socketId },
        { userId: v.userId, socketId: v.socketId },
        now(),
        config.reportBufferSize,
      );

      metrics?.incChatStarted();
      logger.info('match.created', { roomId: room.roomId });

      const matchPayload = {
        roomId: room.roomId,
        sharedInterests: [] as [],
      };
      sockU.emit(SERVER_EVENTS.MATCH_FOUND, matchPayload);
      sockV.emit(SERVER_EVENTS.MATCH_FOUND, matchPayload);
    }
  }, config.matcherTickMs);
  matcherTimer.unref?.();

  io.on('connection', (socket: AppSocket) => {
    const userId = socket.data.userId;

    let userSockets = onlineSocketsByUser.get(userId);
    if (!userSockets) {
      userSockets = new Set();
      onlineSocketsByUser.set(userId, userSockets);
    }
    userSockets.add(socket.id);
    metrics?.recordOnlineCount(getOnlineCount());

    msgLimiters.set(
      socket.id,
      new InMemoryRateLimiter(config.msgRateLimitMax, config.msgRateLimitWindowMs, now),
    );

    logger.info('socket.connected', { socketId: socket.id, online: getOnlineCount() });
    broadcastPresence();

    socket.on(CLIENT_EVENTS.QUEUE_JOIN, async (rawPayload) => {
      if (!isAcceptingQueueJoins()) {
        socket.emit(SERVER_EVENTS.ERROR, {
          code: 'server_restarting',
          message: 'Server is updating. Please try again in a moment.',
        });
        return;
      }

      const parsed = queueJoinSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        socket.emit(SERVER_EVENTS.ERROR, {
          code: 'invalid_payload',
          message: 'Invalid queue request.',
        });
        return;
      }

      try {
        const modStatus = await moderationStore.getUserStatus(userId, now());
        if (modStatus.banned) {
          socket.emit(SERVER_EVENTS.ERROR, {
            code: 'banned',
            message: 'Your account is currently banned from chatting.',
          });
          return;
        }
        if (modStatus.cooldownUntil) {
          socket.emit(SERVER_EVENTS.CHAT_WARNING, {
            code: 'cooldown',
            message: `You are in a cooldown. Try again in ${formatRemainingWait(modStatus.cooldownUntil, now())}.`,
            retryAt: modStatus.cooldownUntil,
          });
          return;
        }
      } catch (err) {
        logger.error('queue.moderation_check_failed', {
          error: err instanceof Error ? err.message : String(err),
        });
        socket.emit(SERVER_EVENTS.ERROR, {
          code: 'internal_error',
          message: 'Unable to start searching right now.',
        });
        return;
      }

      const limit = queueJoinLimiter.consume(userId);
      if (!limit.allowed) {
        socket.emit(SERVER_EVENTS.CHAT_WARNING, {
          code: 'rate_limited',
          message: 'Too many search attempts. Please wait a moment.',
          retryAt: new Date(now() + limit.retryAfterSeconds * 1000).toISOString(),
        });
        return;
      }

      if (!turnstileCache.hasValidPass(userId)) {
        const ip = socket.handshake.address || '';
        const ok = await verifyTurnstile(parsed.data.turnstileToken, ip);
        if (!ok) {
          socket.emit(SERVER_EVENTS.ERROR, {
            code: 'turnstile_failed',
            message: 'Human check failed. Please complete the check and try again.',
          });
          return;
        }
        turnstileCache.grant(userId);
      }

      const existingRoom = rooms.getByUserId(userId);
      if (existingRoom) {
        endRoomAndNotifyPartner(existingRoom.roomId, userId);
      }

      queue.removeByUserId(userId);

      let blockedIds: Set<string>;
      try {
        blockedIds = await blockStore.getBlockedIds(userId);
      } catch (err) {
        logger.error('queue.block_lookup_failed', {
          error: err instanceof Error ? err.message : String(err),
        });
        socket.emit(SERVER_EVENTS.ERROR, {
          code: 'internal_error',
          message: 'Unable to start searching right now.',
        });
        return;
      }

      if (!socket.connected || !isAcceptingQueueJoins()) return;

      const joinedAt = now();
      queue.enqueue({
        userId,
        socketId: socket.id,
        joinedAt,
        blockedIds,
      });

      socket.emit(SERVER_EVENTS.QUEUE_SEARCHING, {
        startedAt: new Date(joinedAt).toISOString(),
      });
    });

    socket.on(CLIENT_EVENTS.QUEUE_LEAVE, () => {
      queue.removeBySocketId(socket.id);
    });

    socket.on(CLIENT_EVENTS.CHAT_MESSAGE, async (rawPayload) => {
      const parsed = chatMessageSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      const trimmed = parsed.data.text.trim();
      if (trimmed.length === 0) return;

      if (trimmed.length > config.maxMessageLength) {
        socket.emit(SERVER_EVENTS.ERROR, {
          code: 'message_too_long',
          message: `Messages must be ${config.maxMessageLength} characters or fewer.`,
        });
        return;
      }

      const limiter = msgLimiters.get(socket.id);
      if (limiter) {
        const limit = limiter.consume(socket.id);
        if (!limit.allowed) {
          socket.emit(SERVER_EVENTS.CHAT_WARNING, {
            code: 'rate_limited',
            message: "You're sending messages too fast. Please slow down.",
            retryAt: new Date(now() + limit.retryAfterSeconds * 1000).toISOString(),
          });
          return;
        }
      }

      const room = rooms.getBySocketId(socket.id);
      if (!room) return;
      const partner = rooms.getPartner(room, userId);
      if (!partner) return;

      const profanity = profanityMatcher.check(trimmed);
      const id = rooms.nextMessageId(room);
      const at = new Date(now()).toISOString();

      metrics?.incMessageSent(profanity.flagged);

      // Store only in per-room RAM ring buffer (deleted when room + grace expires)
      room.ramBuffer.push({
        id,
        senderId: userId,
        text: trimmed,
        flagged: profanity.flagged,
        at,
      });

      // IMPORTANT: Never persist or log `trimmed` message text!
      socket.emit(SERVER_EVENTS.CHAT_ACK, {
        clientId: parsed.data.clientId,
        id,
        flagged: profanity.flagged,
      });
      io.to(partner.socketId).emit(SERVER_EVENTS.CHAT_MESSAGE, {
        id,
        text: trimmed,
        flagged: profanity.flagged,
        at,
      });

      if (profanity.flagged) {
        socket.emit(SERVER_EVENTS.CHAT_WARNING, {
          code: 'offensive',
          message: 'Offensive language detected. Please keep it respectful.',
        });

        if (profanity.severity >= 2) {
          try {
            const strikeResult = await moderationStore.recordOffensiveStrike(
              userId,
              room.ramBuffer.snapshot(),
              now(),
            );
            if (strikeResult.autoBanned) {
              socket.emit(SERVER_EVENTS.CHAT_WARNING, {
                code: 'cooldown',
                message: 'Your account has been temporarily banned pending review.',
              });
            } else if (strikeResult.cooldownUntil) {
              socket.emit(SERVER_EVENTS.CHAT_WARNING, {
                code: 'cooldown',
                message: `Repeated flags triggered a ${formatRemainingWait(strikeResult.cooldownUntil, now())} matching cooldown.`,
                retryAt: strikeResult.cooldownUntil,
              });
            }
          } catch (err) {
            logger.error('moderation.strike_record_failed', {
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      } else if (containsPersonalInfo(trimmed)) {
        socket.emit(SERVER_EVENTS.CHAT_WARNING, {
          code: 'personal_info',
          message: "Don't share personal info. It's against the rules.",
        });
      }
    });

    socket.on(CLIENT_EVENTS.CHAT_TYPING, (rawPayload) => {
      const parsed = chatTypingSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      const room = rooms.getBySocketId(socket.id);
      if (!room) return;
      const partner = rooms.getPartner(room, userId);
      if (!partner) return;

      io.to(partner.socketId).emit(SERVER_EVENTS.CHAT_TYPING, {
        isTyping: parsed.data.isTyping,
      });
    });

    socket.on(CLIENT_EVENTS.CHAT_SEEN, (rawPayload) => {
      const parsed = chatSeenSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      const room = rooms.getBySocketId(socket.id);
      if (!room) return;
      const partner = rooms.getPartner(room, userId);
      if (!partner) return;

      io.to(partner.socketId).emit(SERVER_EVENTS.CHAT_SEEN, {
        upToId: parsed.data.upToId,
      });
    });

    socket.on(CLIENT_EVENTS.CHAT_LEAVE, (rawPayload) => {
      const parsed = chatLeaveSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      queue.removeBySocketId(socket.id);
      const room = rooms.getBySocketId(socket.id);
      if (room) {
        logger.info('chat.left', { roomId: room.roomId, reason: parsed.data.reason });
        endRoomAndNotifyPartner(room.roomId, userId);
      }
    });

    socket.on('disconnect', (reason) => {
      queue.removeBySocketId(socket.id);
      msgLimiters.delete(socket.id);

      const room = rooms.getBySocketId(socket.id);
      if (room) {
        endRoomAndNotifyPartner(room.roomId, userId);
      }

      const sockets = onlineSocketsByUser.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineSocketsByUser.delete(userId);
        }
      }

      logger.info('socket.disconnected', { socketId: socket.id, reason });
    });
  });

  const blockByRoom = async (blockerId: string, roomId: string): Promise<{ blocked: boolean }> => {
    const activeRoom = rooms.getById(roomId);
    let targetId: string | null = null;

    if (activeRoom) {
      const partner = rooms.getPartner(activeRoom, blockerId);
      if (!partner) return { blocked: false };
      targetId = partner.userId;
      endRoomAndNotifyPartner(activeRoom.roomId, blockerId);
    } else {
      cleanupRecentRooms();
      const recent = recentRooms.get(roomId);
      if (!recent) return { blocked: false };
      if (recent.userA === blockerId) targetId = recent.userB;
      else if (recent.userB === blockerId) targetId = recent.userA;
      else return { blocked: false };
    }

    await blockStore.addBlock(blockerId, targetId);
    queue.addBlockPair(blockerId, targetId);
    logger.info('moderation.blocked', { roomId });
    return { blocked: true };
  };

  const getReportContextForRoom = (
    reporterId: string,
    roomId: string,
  ): RoomReportContext | null => {
    const activeRoom = rooms.getById(roomId);
    if (activeRoom) {
      const partner = rooms.getPartner(activeRoom, reporterId);
      if (!partner) return null;
      return {
        reportedId: partner.userId,
        evidence: activeRoom.ramBuffer.snapshot(),
        evidenceSource: 'server_buffer',
      };
    }

    cleanupRecentRooms();
    const recent = recentRooms.get(roomId);
    if (!recent) return null;
    if (recent.userA !== reporterId && recent.userB !== reporterId) return null;
    return {
      reportedId: recent.userA === reporterId ? recent.userB : recent.userA,
      evidence: recent.bufferSnapshot.map((item) => ({ ...item })),
      evidenceSource: 'server_buffer',
    };
  };

  return {
    io,
    getOnlineCount,
    getRoomManager: () => rooms,
    getQueue: () => queue,
    blockByRoom,
    getReportContextForRoom,
    emitRestarting: (payload) => {
      io.emit(SERVER_EVENTS.SERVER_RESTARTING, payload);
    },
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(presenceTimer);
        clearInterval(matcherTimer);
        io.close(() => resolve());
      }),
  };
}
