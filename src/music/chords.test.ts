import { describe, expect, it } from 'vitest';
import { chordPitches, diatonicChords, parseChord, progressionChords, PROGRESSIONS } from './chords';
import { parseKey } from './theory';

describe('chords', () => {
  it('reads chord symbols', () => {
    expect(parseChord('Am')).toEqual({ root: 9, suffix: 'm', intervals: [0, 3, 7] });
    expect(parseChord('Bbmaj7')?.root).toBe(10);
    expect(parseChord('Xm')).toBeNull();
    expect(parseChord('Cwhatever')).toBeNull();
  });

  it('voices chords from C3 upward', () => {
    expect(chordPitches('C')).toEqual([48, 52, 55]);
    expect(chordPitches('Am')).toEqual([57, 60, 64]);
    expect(chordPitches('G7')).toEqual([55, 59, 62, 65]);
    expect(chordPitches('nonsense')).toEqual([]);
  });

  it('lists the chords of a major key', () => {
    expect(diatonicChords(parseKey('C major')!).map((c) => `${c.symbol} ${c.numeral}`)).toEqual([
      'C I', 'Dm ii', 'Em iii', 'F IV', 'G V', 'Am vi', 'Bdim vii°',
    ]);
  });

  it('lists the chords of a minor key, using flats where the key does', () => {
    expect(diatonicChords(parseKey('D minor')!).map((c) => c.symbol)).toEqual([
      'Dm', 'Edim', 'F', 'Gm', 'Am', 'Bb', 'C',
    ]);
  });

  it('fills bars with a progression, repeating it', () => {
    const pop = PROGRESSIONS.major[0];
    expect(progressionChords(parseKey('G major')!, pop, 6)).toEqual(['G', 'D', 'Em', 'C', 'G', 'D']);
  });
});
