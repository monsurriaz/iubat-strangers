const ZERO_WIDTH_REGEX = /[\u200B-\u200D\uFEFF\u00AD\u2060]/g;

const LEET_MAP: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '0': 'o',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '3': 'e',
  $: 's',
  '5': 's',
  '7': 't',
  '+': 't',
  '8': 'b',
  '9': 'g',
  '6': 'g',
};

function mapLeetspeak(input: string): string {
  let out = '';
  for (const ch of input) {
    out += LEET_MAP[ch] ?? ch;
  }
  return out;
}

/**
 * Collapses runs of identical characters to at most `maxRun` (1 or 2).
 */
export function collapseRepeats(input: string, maxRun: 1 | 2): string {
  if (!input) return '';
  let out = '';
  let prev = '';
  let run = 0;

  for (const ch of input) {
    if (ch === prev) {
      run += 1;
    } else {
      prev = ch;
      run = 1;
    }
    if (run <= maxRun) {
      out += ch;
    }
  }
  return out;
}

/**
 * Joins single-letter sequences separated by whitespace or punctuation
 * (e.g. "b a d w o r d", "b.a.d.w.o.r.d", "b*a*d*w*o*r*d" -> "badword").
 * Preserves multi-letter normal words separated by spaces so harmless words
 * don't accidentally merge into a banned word.
 */
function joinSeparatedLetters(input: string): string[] {
  // Split on whitespace into chunks; within each chunk strip non-letter separators
  const chunks = input.split(/\s+/).filter(Boolean);
  const results: string[] = [];

  // 1. Strip internal punctuation per chunk (catches "b.a.d.w.o.r.d", "b*d*w*r*d")
  for (const chunk of chunks) {
    const cleaned = chunk.replace(/[^\p{L}\p{N}]/gu, '');
    if (cleaned) results.push(cleaned);
  }

  // 2. Join consecutive single-letter chunks (catches "b a d w o r d")
  let buffer = '';
  for (const chunk of chunks) {
    const cleaned = chunk.replace(/[^\p{L}\p{N}]/gu, '');
    if (cleaned.length === 1) {
      buffer += cleaned;
    } else {
      if (buffer.length >= 2) results.push(buffer);
      buffer = '';
    }
  }
  if (buffer.length >= 2) results.push(buffer);

  return results;
}

export interface NormalizedText {
  /** Candidate tokens (with 1-repeat and 2-repeat collapsed variants). */
  tokens: string[];
  /** Continuous separator-stripped string for severity-3 substring checks. */
  compact: string;
}

/**
 * Normalizes user text for profanity matching:
 * NFKC -> lowercase -> strip zero-width -> leetspeak -> separator removal -> repeat collapse (1 & 2).
 */
export function normalizeForProfanity(raw: string): NormalizedText {
  const nfkc = raw.normalize('NFKC').toLowerCase().replace(ZERO_WIDTH_REGEX, '');
  const leet = mapLeetspeak(nfkc);

  const rawTokens = joinSeparatedLetters(leet);
  const tokenSet = new Set<string>();

  for (const tok of rawTokens) {
    tokenSet.add(tok);
    tokenSet.add(collapseRepeats(tok, 1));
    tokenSet.add(collapseRepeats(tok, 2));
  }

  const strippedAll = leet.replace(/[^\p{L}\p{N}]/gu, '');
  const compact = collapseRepeats(strippedAll, 1);

  return {
    tokens: Array.from(tokenSet),
    compact,
  };
}
