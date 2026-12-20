import { describe, expect, it } from 'vitest';
import { containsPersonalInfo } from '../modules/moderation/nudges.js';
import { ProfanityMatcher, loadSeedBannedWords } from '../modules/moderation/profanity.js';
import { RoomRamBuffer } from '../modules/rooms/ramBuffer.js';

describe('ProfanityMatcher & normalizer (spec 13.1)', () => {
  const matcher = new ProfanityMatcher([
    ...loadSeedBannedWords(),
    { word: 'ass', lang: 'en', severity: 2 },
  ]);

  it('catches obfuscated variants: leetspeak, repeats, zero-width, separators, and Bangla/Banglish', () => {
    expect(matcher.check('badword').flagged).toBe(true);
    expect(matcher.check('b@dw0rd').flagged).toBe(true);
    expect(matcher.check('baaaadwoooord').flagged).toBe(true);
    expect(matcher.check('b a d w o r d').flagged).toBe(true);
    expect(matcher.check('b.a.d.w.o.r.d').flagged).toBe(true);
    expect(matcher.check('b\u200Ba\u200Bdword').flagged).toBe(true);
    expect(matcher.check('ｇａｌｉｔｅｓｔ').flagged).toBe(true); // NFKC fullwidth
    expect(matcher.check('g@l!t3st').flagged).toBe(true);
    expect(matcher.check('এটা গালিটেস্ট ছিল').flagged).toBe(true);

    // Severity 3 catches substring
    const sev3 = matcher.check('somethinghateslurhere');
    expect(sev3.flagged).toBe(true);
    expect(sev3.severity).toBe(3);
  });

  it('does not false-positive on harmless words containing severity 1/2 substrings', () => {
    expect(matcher.check('I passed the class').flagged).toBe(false);
    expect(matcher.check('Sit on the grass').flagged).toBe(false);
    expect(matcher.check('Assignment submitted').flagged).toBe(false);
    expect(matcher.check('Hello IUBAT friends!').flagged).toBe(false);
  });
});

describe('Personal-info nudge (spec 13.2)', () => {
  it('detects BD phone numbers, URLs, @handles, and social app keywords', () => {
    expect(containsPersonalInfo('call me 01712345678')).toBe(true);
    expect(containsPersonalInfo('my number +8801812-345678')).toBe(true);
    expect(containsPersonalInfo('check https://example.com')).toBe(true);
    expect(containsPersonalInfo('add me @student_id')).toBe(true);
    expect(containsPersonalInfo('message me on WhatsApp')).toBe(true);
    expect(containsPersonalInfo('find me on facebook')).toBe(true);

    expect(containsPersonalInfo('How was your CSE midterm?')).toBe(false);
  });
});

describe('RoomRamBuffer (spec 13.4)', () => {
  it('keeps only the last N messages in RAM and clears cleanly', () => {
    const buf = new RoomRamBuffer(3);
    for (let i = 1; i <= 5; i++) {
      buf.push({
        id: `m-${i}`,
        senderId: 'u1',
        text: `msg ${i}`,
        flagged: false,
        at: '2026-01-01T00:00:00Z',
      });
    }

    const snap = buf.snapshot();
    expect(snap.map((m) => m.id)).toEqual(['m-3', 'm-4', 'm-5']);

    buf.clear();
    expect(buf.snapshot()).toEqual([]);
  });
});
