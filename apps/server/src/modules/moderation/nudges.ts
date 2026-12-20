const BD_PHONE_REGEX = /(?:\+?88[\s-]?)?01[3-9](?:[\s-]?\d){8}\b/;
const URL_REGEX = /(?:https?:\/\/|www\.)\S+/i;
const HANDLE_REGEX = /(?:^|\s)@[a-zA-Z0-9_.]{2,}/;
const SOCIAL_KEYWORD_REGEX =
  /\b(?:whatsapp|whats\s*app|facebook|fb|instagram|insta|messenger|telegram|snapchat|imo)\b/i;

/**
 * Soft personal-info nudge detector (spec 13.2).
 * Does NOT blur the message; triggers a warning only for the sender.
 */
export function containsPersonalInfo(text: string): boolean {
  if (!text) return false;
  return (
    BD_PHONE_REGEX.test(text) ||
    URL_REGEX.test(text) ||
    HANDLE_REGEX.test(text) ||
    SOCIAL_KEYWORD_REGEX.test(text)
  );
}
