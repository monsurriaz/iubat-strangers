import type { MATCH_MODES, REPORT_REASONS } from './constants.js';
import type { DepartmentKey } from './departments.js';
import type { InterestKey } from './interests.js';

export type MatchMode = (typeof MATCH_MODES)[number];
export type ReportReason = (typeof REPORT_REASONS)[number];

export type ChatWarningCode = 'offensive' | 'personal_info' | 'rate_limited' | 'cooldown';
export type LeaveReason = 'end' | 'next';
export type ChatEndReason = 'timeout' | 'left';
export type ReportContext = 'stranger' | 'friend';
export type ReportStatus = 'open' | 'actioned' | 'dismissed';
export type EvidenceSource = 'server_buffer' | 'client' | 'stored';
export type WordLang = 'en' | 'bn' | 'banglish';
export type WordSeverity = 1 | 2 | 3;

export interface HealthResponse {
  status: 'ok' | 'error';
  db: 'up' | 'down';
  uptimeSeconds: number;
  timestamp: string;
}

export interface GuestAuthResponse {
  userId: string;
  sessionToken: string;
  backupCode: string;
}

export interface RestoreAuthResponse {
  userId: string;
  sessionToken: string;
}

export interface MeResponse {
  userId: string;
  isVerified: boolean;
}

export interface OnlineStatsResponse {
  online: number;
}

export interface MatchPreferences {
  interests?: InterestKey[];
  mode?: MatchMode;
  department?: DepartmentKey;
  batch?: number;
  verifiedOnly?: boolean;
}

export interface FriendMessage {
  id: string;
  friendshipId: string;
  senderId: string;
  body: string;
  flagged: boolean;
  createdAt: string;
}

export interface FriendSummary {
  friendshipId: string;
  lastMessage: string | null;
  lastAt: string | null;
  unread: number;
}

export interface SavedChatMessage {
  id: string;
  from: 'me' | 'stranger' | 'system';
  text: string;
  flagged?: boolean;
  at: string;
}

export interface SavedChat {
  id: string;
  savedAt: string;
  expiresAt: string;
  messages: SavedChatMessage[];
}
