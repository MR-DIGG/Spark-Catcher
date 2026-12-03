import { describe, expect, it } from 'vitest';
import {
  chordNoteNames,
  chordPitches,
  chordsWithNote,
  chordVariants,
  colorChords,
  diatonicChords,
  noteRole,
  numeralFor,
  parseChord,
  progressionChords,
  PROGRESSIONS,
} from './chords';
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

describe('chords for a melody note', () => {
  const C = parseKey('C major')!;

  it('lists the key chords that contain the note first', () => {
    const list = chordsWithNote(64, C); // E
    const key = list.filter((c) => c.group === 'key').map((c) => c.symbol);
    expect(key.slice(0, 3)).toEqual(['C', 'Em', 'Am']);
    expect(list.find((c) => c.symbol === 'C')?.role).toBe('3rd');
    expect(list.find((c) => c.symbol === 'Am')?.role).toBe('5th');
  });

  it('then colour chords, then other chords, each only once', () => {
    const list = chordsWithNote(67, C); // G
    expect(list.some((c) => c.group === 'color' && c.symbol === 'Eb')).toBe(true);
    expect(list.filter((c) => c.group === 'outside').length).toBeGreaterThan(0);
    expect(list.every((c) => noteRole(c.symbol, 67) !== null)).toBe(true);
    const ids = list.map((c) => chordNoteNames(c.symbol).sort().join());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('works without a key', () => {
    expect(chordsWithNote(60, null).map((c) => c.symbol)).toContain('F');
  });
});

describe('colour chords and numerals', () => {
  it('borrows bVII, iv and bVI in a major key', () => {
    const symbols = colorChords(parseKey('G major')!).map((c) => c.symbol);
    expect(symbols).toEqual(expect.arrayContaining(['F', 'Cm', 'Eb']));
  });

  it('names chords with Roman numerals', () => {
    const C = parseKey('C major')!;
    expect(numeralFor('Am', C)).toBe('vi');
    expect(numeralFor('Fmaj7', C)).toBe('IVmaj7');
    expect(numeralFor('Am7', C)).toBe('vi7');
    expect(numeralFor('Bb', C)).toBe('♭VII');
    expect(numeralFor('F#', C)).toBeNull();
  });

  it('offers flavours of a chord that all parse', () => {
    expect(chordVariants('G')).toContain('Gadd9');
    expect(chordVariants('Am')).toContain('Am7');
    for (const v of [...chordVariants('Bb'), ...chordVariants('F#m')]) expect(parseChord(v)).not.toBeNull();
  });
});

describe('chord note names', () => {
  it('spells notes the way they are written', () => {
    expect(chordNoteNames('Fm')).toEqual(['F', 'Ab', 'C']);
    expect(chordNoteNames('E')).toEqual(['E', 'G#', 'B']);
    expect(chordNoteNames('Bb')).toEqual(['Bb', 'D', 'F']);
    expect(chordNoteNames('Cadd9')).toEqual(['C', 'E', 'G', 'D']);
    expect(chordNoteNames('Bdim')).toEqual(['B', 'D', 'F']);
  });
});
