import type { DepartmentKey } from './departments.js';
import type { InterestKey } from './interests.js';
import type {
  ChatEndReason,
  ChatWarningCode,
  FriendMessage,
  LeaveReason,
  MatchMode,
} from './types.js';

export const CLIENT_EVENTS = {
  QUEUE_JOIN: 'queue:join',
  QUEUE_LEAVE: 'queue:leave',
  CHAT_MESSAGE: 'chat:message',
  CHAT_TYPING: 'chat:typing',
  CHAT_SEEN: 'chat:seen',
  CHAT_LEAVE: 'chat:leave',
  CHAT_TALK_AGAIN: 'chat:talk_again',
  FRIEND_REQUEST: 'friend:request',
  FRIEND_RESPOND: 'friend:respond',
  FRIEND_MESSAGE: 'friend:message',
  FRIEND_TYPING: 'friend:typing',
  FRIEND_READ: 'friend:read',
} as const;

export const SERVER_EVENTS = {
  PRESENCE_COUNT: 'presence:count',
  QUEUE_SEARCHING: 'queue:searching',
  MATCH_FOUND: 'match:found',
  CHAT_MESSAGE: 'chat:message',
  CHAT_ACK: 'chat:ack',
  CHAT_WARNING: 'chat:warning',
  CHAT_TYPING: 'chat:typing',
  CHAT_SEEN: 'chat:seen',
  CHAT_PARTNER_LEFT: 'chat:partner_left',
  CHAT_BROKEN: 'chat:broken',
  CHAT_RESTORED: 'chat:restored',
  CHAT_ENDED: 'chat:ended',
  FRIEND_UNLOCKED: 'friend:unlocked',
  FRIEND_INCOMING: 'friend:incoming',
  FRIEND_PENDING: 'friend:pending',
  FRIEND_ADDED: 'friend:added',
  FRIEND_REMOVED: 'friend:removed',
  FRIEND_MESSAGE: 'friend:message',
  FRIEND_TYPING: 'friend:typing',
  FRIEND_UNREAD: 'friend:unread',
  SERVER_RESTARTING: 'server:restarting',
  ERROR: 'error',
} as const;

export interface QueueJoinPayload {
  turnstileToken?: string;
  interests?: InterestKey[];
  mode?: MatchMode;
  department?: DepartmentKey;
  batch?: number;
  verifiedOnly?: boolean;
}

export interface ChatMessageClientPayload {
  clientId: string;
  text: string;
}

export interface ChatTypingPayload {
  isTyping: boolean;
}

export interface ChatSeenPayload {
  upToId: string;
}

export interface ChatLeavePayload {
  reason: LeaveReason;
}

export interface FriendRespondPayload {
  accept: boolean;
}

export interface FriendMessageClientPayload {
  friendshipId: string;
  clientId: string;
  text: string;
}

export interface FriendTypingClientPayload {
  friendshipId: string;
  isTyping: boolean;
}

export interface FriendReadClientPayload {
  friendshipId: string;
  upToMessageId: string;
}

export interface PresenceCountPayload {
  online: number;
}

export interface QueueSearchingPayload {
  startedAt: string;
}

/**
 * Per spec 25.1, `partner.verified` is omitted while email verification is off.
 */
export interface MatchFoundPayload {
  roomId: string;
  sharedInterests: InterestKey[];
  sharedDepartment?: DepartmentKey;
}

export interface ChatMessageServerPayload {
  id: string;
  text: string;
  flagged: boolean;
  at: string;
}

export interface ChatAckPayload {
  clientId: string;
  id: string;
  flagged: boolean;
}

export interface ChatWarningPayload {
  code: ChatWarningCode;
  message: string;
  retryAt?: string;
}

export interface ChatBrokenPayload {
  expiresAt: string;
}

export interface ChatEndedPayload {
  reason: ChatEndReason;
}

export interface FriendAddedPayload {
  friendshipId: string;
}

export interface FriendRemovedPayload {
  friendshipId: string;
}

export interface FriendMessageServerPayload {
  friendshipId: string;
  message: FriendMessage;
}

export interface FriendTypingServerPayload {
  friendshipId: string;
  isTyping: boolean;
}

export interface FriendUnreadPayload {
  friendshipId: string;
  count: number;
}

export interface ServerRestartingPayload {
  inSeconds: number;
}

export interface SocketErrorPayload {
  code: string;
  message: string;
}

export interface ClientToServerEvents {
  [CLIENT_EVENTS.QUEUE_JOIN]: (payload: QueueJoinPayload) => void;
  [CLIENT_EVENTS.QUEUE_LEAVE]: () => void;
  [CLIENT_EVENTS.CHAT_MESSAGE]: (payload: ChatMessageClientPayload) => void;
  [CLIENT_EVENTS.CHAT_TYPING]: (payload: ChatTypingPayload) => void;
  [CLIENT_EVENTS.CHAT_SEEN]: (payload: ChatSeenPayload) => void;
  [CLIENT_EVENTS.CHAT_LEAVE]: (payload: ChatLeavePayload) => void;
  [CLIENT_EVENTS.CHAT_TALK_AGAIN]: () => void;
  [CLIENT_EVENTS.FRIEND_REQUEST]: () => void;
  [CLIENT_EVENTS.FRIEND_RESPOND]: (payload: FriendRespondPayload) => void;
  [CLIENT_EVENTS.FRIEND_MESSAGE]: (payload: FriendMessageClientPayload) => void;
  [CLIENT_EVENTS.FRIEND_TYPING]: (payload: FriendTypingClientPayload) => void;
  [CLIENT_EVENTS.FRIEND_READ]: (payload: FriendReadClientPayload) => void;
}

export interface ServerToClientEvents {
  [SERVER_EVENTS.PRESENCE_COUNT]: (payload: PresenceCountPayload) => void;
  [SERVER_EVENTS.QUEUE_SEARCHING]: (payload: QueueSearchingPayload) => void;
  [SERVER_EVENTS.MATCH_FOUND]: (payload: MatchFoundPayload) => void;
  [SERVER_EVENTS.CHAT_MESSAGE]: (payload: ChatMessageServerPayload) => void;
  [SERVER_EVENTS.CHAT_ACK]: (payload: ChatAckPayload) => void;
  [SERVER_EVENTS.CHAT_WARNING]: (payload: ChatWarningPayload) => void;
  [SERVER_EVENTS.CHAT_TYPING]: (payload: ChatTypingPayload) => void;
  [SERVER_EVENTS.CHAT_SEEN]: (payload: ChatSeenPayload) => void;
  [SERVER_EVENTS.CHAT_PARTNER_LEFT]: () => void;
  [SERVER_EVENTS.CHAT_BROKEN]: (payload: ChatBrokenPayload) => void;
  [SERVER_EVENTS.CHAT_RESTORED]: () => void;
  [SERVER_EVENTS.CHAT_ENDED]: (payload: ChatEndedPayload) => void;
  [SERVER_EVENTS.FRIEND_UNLOCKED]: () => void;
  [SERVER_EVENTS.FRIEND_INCOMING]: () => void;
  [SERVER_EVENTS.FRIEND_PENDING]: () => void;
  [SERVER_EVENTS.FRIEND_ADDED]: (payload: FriendAddedPayload) => void;
  [SERVER_EVENTS.FRIEND_REMOVED]: (payload: FriendRemovedPayload) => void;
  [SERVER_EVENTS.FRIEND_MESSAGE]: (payload: FriendMessageServerPayload) => void;
  [SERVER_EVENTS.FRIEND_TYPING]: (payload: FriendTypingServerPayload) => void;
  [SERVER_EVENTS.FRIEND_UNREAD]: (payload: FriendUnreadPayload) => void;
  [SERVER_EVENTS.SERVER_RESTARTING]: (payload: ServerRestartingPayload) => void;
  [SERVER_EVENTS.ERROR]: (payload: SocketErrorPayload) => void;
}
