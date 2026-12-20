import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import type { WordLang, WordSeverity } from '@iubat-strangers/shared';
import { collapseRepeats, normalizeForProfanity } from './normalize.js';

export interface BannedWordRecord {
  word: string;
  lang: WordLang;
  severity: WordSeverity;
}

export interface ProfanityCheckResult {
  flagged: boolean;
  severity: 0 | WordSeverity;
}

interface CompiledWord {
  normalized1: string;
  normalized2: string;
  severity: WordSeverity;
}

export class ProfanityMatcher {
  private exactTokens = new Map<string, WordSeverity>();
  private substringWords: CompiledWord[] = [];

  constructor(words: BannedWordRecord[] = []) {
    this.reload(words);
  }

  reload(words: BannedWordRecord[]): void {
    const nextExact = new Map<string, WordSeverity>();
    const nextSubstrings: CompiledWord[] = [];

    for (const entry of words) {
      const cleaned = entry.word
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, '');
      if (!cleaned) continue;

      const v1 = collapseRepeats(cleaned, 1);
      const v2 = collapseRepeats(cleaned, 2);
      const severity = entry.severity;

      for (const variant of [cleaned, v1, v2]) {
        const existing = nextExact.get(variant);
        if (!existing || severity > existing) {
          nextExact.set(variant, severity);
        }
      }

      if (severity === 3 && v1.length >= 4) {
        nextSubstrings.push({ normalized1: v1, normalized2: v2, severity });
      }
    }

    this.exactTokens = nextExact;
    this.substringWords = nextSubstrings;
  }

  check(text: string): ProfanityCheckResult {
    if (!text || text.trim().length === 0) {
      return { flagged: false, severity: 0 };
    }

    const { tokens, compact } = normalizeForProfanity(text);
    let maxSeverity: 0 | WordSeverity = 0;

    for (const token of tokens) {
      const sev = this.exactTokens.get(token);
      if (sev && sev > maxSeverity) {
        maxSeverity = sev;
      }
    }

    if (maxSeverity < 3 && compact.length > 0) {
      for (const entry of this.substringWords) {
        if (compact.includes(entry.normalized1) || compact.includes(entry.normalized2)) {
          maxSeverity = 3;
          break;
        }
      }
    }

    return {
      flagged: maxSeverity > 0,
      severity: maxSeverity,
    };
  }
}

export function loadSeedBannedWords(): BannedWordRecord[] {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const seedPath = path.resolve(currentDir, '../../../data/banned_words.seed.json');
  if (!fs.existsSync(seedPath)) return [];
  const raw = fs.readFileSync(seedPath, 'utf8');
  return JSON.parse(raw) as BannedWordRecord[];
}

export async function loadOrSeedBannedWords(db: pg.Pool): Promise<BannedWordRecord[]> {
  const countRes = await db.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM banned_words',
  );
  const count = Number.parseInt(countRes.rows[0]?.count ?? '0', 10);

  if (count === 0) {
    const seed = loadSeedBannedWords();
    for (const item of seed) {
      await db.query(
        `INSERT INTO banned_words (word, lang, severity)
         VALUES ($1, $2, $3)
         ON CONFLICT (word) DO NOTHING`,
        [item.word, item.lang, item.severity],
      );
    }
  }

  const rowsRes = await db.query<{ word: string; lang: WordLang; severity: WordSeverity }>(
    'SELECT word, lang, severity FROM banned_words ORDER BY id ASC',
  );
  return rowsRes.rows;
}
