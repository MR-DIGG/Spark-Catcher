import { describe, expect, it } from 'vitest';
import { TICKS_PER_BEAT, type Note } from '../song/model';
import { guessKey, noteFit, suggestChords } from './harmony';
import { parseKey } from './theory';

const Q = TICKS_PER_BEAT;
const BAR = 4 * Q;

/** Quarter notes in a row. */
function quarters(pitches: number[]): Note[] {
  return pitches.map((pitch, i) => ({ tick: i * Q, dur: Q, pitch }));
}

describe('guessKey', () => {
  it('hears Twinkle Twinkle in G as G major', () => {
    const twinkle = quarters([67, 67, 74, 74, 76, 76, 74, 74, 72, 72, 71, 71, 69, 69, 67, 67]);
    expect(guessKey(twinkle)[0].name).toBe('G major');
  });

  it('hears a melody around A with G sharps as A minor', () => {
    const melody = quarters([69, 72, 76, 74, 72, 71, 68, 69, 64, 69, 71, 72, 71, 68, 69, 69]);
    expect(guessKey(melody)[0].name).toBe('A minor');
  });

  it('names keys the way the key picker does, with flats', () => {
    const melody = quarters([63, 65, 67, 68, 70, 72, 74, 75, 70, 67, 63, 63]);
    expect(guessKey(melody)[0].name).toBe('Eb major');
  });

  it('has no guess for an empty melody', () => {
    expect(guessKey([])).toEqual([]);
  });
});

describe('noteFit', () => {
  const c = parseKey('C major');
  it('sorts notes into chord notes, passing notes and clashes', () => {
    expect(noteFit({ pitch: 64, dur: Q }, 'C', c, Q)).toBe('chord');
    expect(noteFit({ pitch: 62, dur: Q / 2 }, 'C', c, Q)).toBe('passing');
    expect(noteFit({ pitch: 65, dur: 2 * Q }, 'C', c, Q)).toBe('clash');
    expect(noteFit({ pitch: 63, dur: Q / 2 }, 'C', c, Q)).toBe('clash');
    expect(noteFit({ pitch: 60, dur: Q }, '', c, Q)).toBeNull();
  });
});

describe('suggestChords', () => {
  const key = parseKey('C major')!;

  it('follows a melody that spells out its chords', () => {
    const melody = quarters([60, 64, 67, 64, 65, 69, 72, 69, 67, 71, 74, 71, 72, 67, 64, 60]);
    const s = suggestChords(melody, key, 4, BAR, Q);
    expect(s[0].symbols).toEqual(['C', 'F', 'G', 'C']);
    expect(s[0].fit).toBeGreaterThan(0.9);
  });

  it('offers up to four different progressions, each one chord per bar', () => {
    const melody = quarters([64, 62, 60, 62, 64, 64, 64, 64, 62, 62, 62, 62, 64, 67, 67, 67]);
    const s = suggestChords(melody, key, 8, BAR, Q);
    expect(s.length).toBe(4);
    expect(new Set(s.map((x) => x.symbols.join(' '))).size).toBe(4);
    for (const x of s) expect(x.symbols.length).toBe(8);
    expect(s.some((x) => x.name.startsWith('Pop') || x.name.startsWith('Ballad') || x.name.startsWith('Folk') || x.name.startsWith('Rock') || x.name.startsWith('Emotional'))).toBe(true);
  });

  it('still suggests chords for an empty section', () => {
    const s = suggestChords([], parseKey('A minor')!, 4, BAR, Q);
    expect(s.length).toBeGreaterThanOrEqual(2);
    expect(s[0].symbols[0]).toBe('Am');
  });
});
