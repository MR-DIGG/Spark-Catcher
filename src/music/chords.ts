/**
 * Chords: the chords that belong to a key, common progressions, and turning
 * a chord symbol such as "Am7" into the notes it contains.
 */
import { parsePitchClass, type Key } from './theory';

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Semitones above the root for each chord quality, keyed by the symbol suffix. */
const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
};

export const CHORD_SUFFIXES = Object.keys(QUALITIES);

export interface ParsedChord {
  root: number;
  suffix: string;
  intervals: number[];
}

/** Reads a chord symbol such as "C", "F#m", "Bbmaj7". Returns null if unknown. */
export function parseChord(symbol: string): ParsedChord | null {
  const m = /^([A-G][#b]?)(.*)$/.exec(symbol.trim());
  if (!m) return null;
  const root = parsePitchClass(m[1]);
  const intervals = QUALITIES[m[2]];
  if (root === null || !intervals) return null;
  return { root, suffix: m[2], intervals };
}

/** MIDI pitches for a chord, voiced with its root at or above `low` (default C3). */
export function chordPitches(symbol: string, low = 48): number[] {
  const c = parseChord(symbol);
  if (!c) return [];
  const root = low + ((c.root - (low % 12) + 12) % 12);
  return c.intervals.map((i) => root + i);
}

export interface DiatonicChord {
  symbol: string;
  /** Roman numeral: upper case for major, lower case for minor. */
  numeral: string;
  degree: number;
}

const MAJOR_TRIADS = ['', 'm', 'm', '', '', 'm', 'dim'];
const MINOR_TRIADS = ['m', 'dim', '', 'm', 'm', '', ''];
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** The seven chords built on the notes of a key. */
export function diatonicChords(key: Key): DiatonicChord[] {
  const names = key.flats ? FLAT_NAMES : SHARP_NAMES;
  const steps = key.mode === 'major' ? MAJOR_STEPS : MINOR_STEPS;
  const qualities = key.mode === 'major' ? MAJOR_TRIADS : MINOR_TRIADS;
  return steps.map((step, i) => {
    const suffix = qualities[i];
    const base = NUMERALS[i];
    const numeral = suffix === 'm' ? base.toLowerCase() : suffix === 'dim' ? `${base.toLowerCase()}°` : base;
    return { symbol: names[(key.tonic + step) % 12] + suffix, numeral, degree: i + 1 };
  });
}

export interface Progression {
  name: string;
  /** Scale degrees, 1 to 7, one per bar. */
  degrees: number[];
}

/** Well-known progressions, as scale degrees, for major and minor keys. */
export const PROGRESSIONS: Record<Key['mode'], Progression[]> = {
  major: [
    { name: 'Pop (I V vi IV)', degrees: [1, 5, 6, 4] },
    { name: 'Ballad (I vi IV V)', degrees: [1, 6, 4, 5] },
    { name: 'Emotional (vi IV I V)', degrees: [6, 4, 1, 5] },
    { name: 'Rock (I IV V IV)', degrees: [1, 4, 5, 4] },
    { name: 'Folk (I IV I V)', degrees: [1, 4, 1, 5] },
  ],
  minor: [
    { name: 'Epic (i VI III VII)', degrees: [1, 6, 3, 7] },
    { name: 'Dark pop (i VII VI VII)', degrees: [1, 7, 6, 7] },
    { name: 'Minor folk (i iv v i)', degrees: [1, 4, 5, 1] },
    { name: 'Andalusian (i VII VI v)', degrees: [1, 7, 6, 5] },
  ],
};

/** Chord symbols for a progression in a key, repeated to fill `bars` bars. */
export function progressionChords(key: Key, progression: Progression, bars: number): string[] {
  const chords = diatonicChords(key);
  return Array.from({ length: bars }, (_, i) => {
    const degree = progression.degrees[i % progression.degrees.length];
    return chords[degree - 1].symbol;
  });
}
