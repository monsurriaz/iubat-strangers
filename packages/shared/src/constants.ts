export const DEFAULT_APP_NAME = 'IUBAT Strangers';

export const MAX_MESSAGE_LENGTH = 1000;
export const MIN_INTERESTS = 3;
export const MAX_INTERESTS = 6;
export const FRIEND_UNLOCK_MESSAGES = 10;
export const FRIEND_MESSAGE_CAP = 100;
export const SAVED_CHAT_TTL_HOURS = 24;
export const SAVED_CHAT_MAX_PER_DAY = 5;

/**
 * Unambiguous uppercase alphabet for 24-character guest backup codes
 * formatted as XXXX-XXXX-XXXX-XXXX-XXXX-XXXX (excludes 0, O, 1, I, L).
 */
export const BACKUP_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const BACKUP_CODE_LENGTH = 24;
export const BACKUP_CODE_GROUP_SIZE = 4;
export const BACKUP_CODE_REGEX = /^[2-9A-HJ-KM-NP-Z]{4}(?:-[2-9A-HJ-KM-NP-Z]{4}){5}$/;

export const MATCH_MODES = ['casual', 'study_help', 'career_advice', 'project_partner'] as const;

export const REPORT_REASONS = [
  'harassment_or_threats',
  'sexual_content',
  'hate_speech',
  'spam_or_selling',
  'asking_for_personal_info',
  'bot_or_ai',
  'other',
] as const;

export const CHAT_START_ANONYMOUS_NOTICE = "Everyone here is anonymous. Don't share personal info.";
