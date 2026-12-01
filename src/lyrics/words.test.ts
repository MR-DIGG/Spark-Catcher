import { beforeAll, describe, expect, it } from 'vitest';
import { loadWords, rhymeScheme, rhymesFor, syllablesOf, type WordList } from './words';
import { beatStrength, checkStress } from './stress';
import { placeSyllables } from './place';
import { splitLyrics } from './syllables';

let words: WordList;
beforeAll(async () => {
  words = await loadWords();
});

describe('word list', () => {
  it('knows common words, their stress and syllables', () => {
    expect(words.get('tonight')?.stress).toBe('01');
    expect(words.get('because')?.stress).toBe('01');
    expect(syllablesOf('beautiful', words)).toBe(3);
    expect(syllablesOf('Heart,', words)).toBe(1);
    // Not in the list: falls back to spelling rules.
    expect(syllablesOf('zorblesque', words)).toBeGreaterThan(0);
  });

  it('finds rhymes, common words first, and near rhymes', () => {
    const r = rhymesFor('night', words)!;
    expect(r.perfect.slice(0, 8)).toEqual(expect.arrayContaining(['right', 'light']));
    expect(r.perfect).not.toContain('night');
    expect(r.near).toEqual(expect.arrayContaining(['like', 'side']));
    expect(rhymesFor('qwxz', words)).toBeNull();
  });

  it('labels a rhyme scheme', () => {
    expect(rhymeScheme(['I walk at night', 'under the moon', 'holding a light', 'singing a tune', ''], words)).toEqual([
      'A', 'B', 'A', 'B', '',
    ]);
  });
});

describe('checkStress', () => {
  const Q = 480;
  const BAR = 4 * Q;

  it('finds a word sung against its stress, and passes one sung right', () => {
    // "be-CAUSE" with "be" on beat 1 and "cause" on the off-beat: wrong.
    // "to-NIGHT" with "to" as a pickup and "night" on beat 1 of the next bar: right.
    const melody = [
      { tick: 0, dur: Q, pitch: 60 },
      { tick: Q + Q / 2, dur: Q / 2, pitch: 62 },
      { tick: BAR - Q, dur: Q, pitch: 64 },
      { tick: BAR, dur: Q, pitch: 65 },
    ];
    const placed = placeSyllables(melody, splitLyrics('because tonight')).notes;
    const problems = checkStress(placed, words, Q, BAR);
    expect(problems).toEqual([{ word: 'because', sung: 'BE-cause', said: 'be-CAUSE', noteIndex: 0 }]);
  });

  it('rates beats in the bar', () => {
    expect([0, 480, 960, 1440, 240].map((t) => beatStrength(t, Q, BAR))).toEqual([3, 1, 2, 1, 0]);
  });
});
