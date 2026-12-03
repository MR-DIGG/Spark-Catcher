/**
 * Chords: the chords that belong to a key, common progressions, and turning
 * a chord symbol such as "Am7" into the notes it contains.
 */
import { parsePitchClass, type Key } from './theory';

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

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
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '9': [0, 4, 7, 10, 14],
  '7sus4': [0, 5, 7, 10],
  m7b5: [0, 3, 6, 10],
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

/** The pitch classes (0 = C to 11 = B) in a chord, root first. */
export function chordPitchClasses(symbol: string): number[] {
  const c = parseChord(symbol);
  if (!c) return [];
  return [...new Set(c.intervals.map((i) => (c.root + i) % 12))];
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PCS = [0, 2, 4, 5, 7, 9, 11];
/** How many letter names above the root each interval is (a 3rd is two letters up). */
const LETTER_STEPS: Record<number, number> = { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 6, 11: 6, 14: 1 };

/** The note names in a chord, spelled the way musicians write them, such as "F Ab C". */
export function chordNoteNames(symbol: string, flats = false): string[] {
  const c = parseChord(symbol);
  if (!c) return [];
  const rootName = /^([A-G][#b]?)/.exec(symbol.trim())![1];
  const rootLetter = LETTERS.indexOf(rootName[0]);
  const seen = new Set<number>();
  const out: string[] = [];
  for (const iv of c.intervals) {
    const pc = (c.root + iv) % 12;
    if (seen.has(pc)) continue;
    seen.add(pc);
    const letter = (rootLetter + (LETTER_STEPS[iv] ?? 0)) % 7;
    let shift = (pc - LETTER_PCS[letter] + 12) % 12;
    if (shift > 6) shift -= 12;
    const name = Math.abs(shift) <= 1 ? LETTERS[letter] + (shift === 1 ? '#' : shift === -1 ? 'b' : '') : (flats ? FLAT_NAMES : SHARP_NAMES)[pc];
    out.push(name);
  }
  return out;
}

/** What a note is in a chord, such as "root", "3rd" or "5th"; null if it is not in it. */
export function noteRole(symbol: string, pitch: number): string | null {
  const c = parseChord(symbol);
  if (!c) return null;
  const pc = ((pitch % 12) + 12) % 12;
  const i = c.intervals.findIndex((iv) => (c.root + iv) % 12 === pc);
  if (i < 0) return null;
  const iv = c.intervals[i];
  const names: Record<number, string> = { 0: 'root', 2: '2nd', 3: '3rd', 4: '3rd', 5: '4th', 6: '5th', 7: '5th', 8: '5th', 9: '6th', 10: '7th', 11: '7th', 14: '9th' };
  return names[iv] ?? null;
}

/** A word or two on how a chord tends to feel, for people new to chords. */
export function chordMood(symbol: string): string {
  const c = parseChord(symbol);
  if (!c) return '';
  const moods: Record<string, string> = {
    '': 'bright, happy',
    m: 'sad, soft',
    dim: 'tense, unstable',
    aug: 'eerie, rising',
    sus2: 'open, airy',
    sus4: 'waiting to resolve',
    '7': 'bluesy, wants to move on',
    maj7: 'dreamy, mellow',
    m7: 'smooth, soulful',
    '6': 'warm, old-time',
    m6: 'mysterious',
    add9: 'shimmery, bright',
    madd9: 'wistful',
    '9': 'funky, rich',
    '7sus4': 'floating, hopeful',
    m7b5: 'dark, searching',
  };
  return moods[c.suffix] ?? '';
}

export interface ColorChord {
  symbol: string;
  numeral: string;
  /** A short plain-language note on what the chord does. */
  hint: string;
}

/**
 * Popular chords from outside the key ("borrowed" chords and the major
 * chords that lead into a key chord), which give a song more colour. These are
 * the ones most used in pop, rock and folk.
 */
export function colorChords(key: Key): ColorChord[] {
  const names = key.flats ? FLAT_NAMES : SHARP_NAMES;
  const flatNames = FLAT_NAMES;
  const at = (steps: number, flat = false) => (flat ? flatNames : names)[(key.tonic + steps) % 12];
  if (key.mode === 'major') {
    return [
      { symbol: at(10, true), numeral: '♭VII', hint: 'rock and anthem sound (borrowed from minor)' },
      { symbol: `${at(5)}m`, numeral: 'iv', hint: 'bittersweet; lovely after IV (borrowed from minor)' },
      { symbol: at(8, true), numeral: '♭VI', hint: 'big, cinematic lift (borrowed from minor)' },
      { symbol: at(3, true), numeral: '♭III', hint: 'bold rock move (borrowed from minor)' },
      { symbol: at(2), numeral: 'II', hint: 'bright; pulls toward V' },
      { symbol: at(4), numeral: 'III', hint: 'dramatic; pulls toward vi' },
      { symbol: at(9), numeral: 'VI', hint: 'surprise; pulls toward ii' },
      { symbol: `${at(0)}7`, numeral: 'I7', hint: 'bluesy; pulls toward IV' },
    ];
  }
  return [
    { symbol: at(7), numeral: 'V', hint: 'strong pull back home to i' },
    { symbol: `${at(7)}7`, numeral: 'V7', hint: 'even stronger pull home' },
    { symbol: at(5), numeral: 'IV', hint: 'brighter, hopeful (Dorian sound)' },
    { symbol: at(1, true), numeral: '♭II', hint: 'dark, dramatic' },
    { symbol: at(0), numeral: 'I', hint: 'sudden happy ending (Picardy third)' },
  ];
}

/** Flavours of a chord: the same root with extra or changed notes. */
export function chordVariants(symbol: string): string[] {
  const c = parseChord(symbol);
  if (!c) return [];
  const root = /^([A-G][#b]?)/.exec(symbol.trim())![1];
  const minor = c.suffix.startsWith('m') && !c.suffix.startsWith('maj');
  const dim = c.suffix === 'dim' || c.suffix === 'm7b5';
  const list = dim
    ? ['dim', 'm7b5']
    : minor
      ? ['m', 'm7', 'madd9', 'm6', 'sus2', 'sus4']
      : ['', '7', 'maj7', 'add9', '6', 'sus2', 'sus4', '7sus4', '9'];
  return list.map((s) => root + s);
}

export interface NoteChord {
  symbol: string;
  /** The Roman numeral in the key, if the chord belongs to it or is a common colour chord. */
  numeral: string | null;
  /** The note's job in the chord: root, 3rd, 5th... */
  role: string;
  /** In the key, a common colour chord, or further out. */
  group: 'key' | 'keyFlavour' | 'color' | 'outside';
}

/**
 * The chords that contain a melody note: chords from the key first, then
 * popular colour chords, then other major and minor chords.
 */
export function chordsWithNote(pitch: number, key: Key | null): NoteChord[] {
  const out: NoteChord[] = [];
  const seen = new Set<string>();
  const add = (symbol: string, numeral: string | null, group: NoteChord['group']) => {
    const role = noteRole(symbol, pitch);
    if (!role) return;
    const id = [...chordPitchClasses(symbol)].sort((a, b) => a - b).join(',');
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ symbol, numeral, role, group });
  };
  if (key) {
    const diatonic = diatonicChords(key);
    for (const c of diatonic) if (!c.symbol.endsWith('dim')) add(c.symbol, c.numeral, 'key');
    // Sevenths and sus chords of the key's chords, still made only of key notes.
    const scale = new Set(diatonic.map((c) => parseChord(c.symbol)!.root));
    for (const c of diatonic) {
      if (c.symbol.endsWith('dim')) continue;
      for (const v of chordVariants(c.symbol)) {
        if (chordPitchClasses(v).every((pc) => scale.has(pc))) add(v, numeralFor(v, key) ?? c.numeral, 'keyFlavour');
      }
    }
    for (const c of diatonic) if (c.symbol.endsWith('dim')) add(c.symbol, c.numeral, 'key');
    for (const c of colorChords(key)) add(c.symbol, c.numeral, 'color');
  }
  const names = key?.flats ? FLAT_NAMES : SHARP_NAMES;
  for (let root = 0; root < 12; root++) {
    for (const q of ['', 'm']) add(names[root] + q, null, 'outside');
  }
  return out;
}

/** A chord's Roman numeral in a key, such as "vi", "IVmaj7" or "♭VII"; null if it is far from the key. */
export function numeralFor(symbol: string, key: Key | null): string | null {
  const c = parseChord(symbol);
  if (!c || !key) return null;
  const color = colorChords(key).find((x) => parseChord(x.symbol)?.root === c.root && x.symbol === symbol);
  if (color) return color.numeral;
  const d = diatonicChords(key).find((x) => parseChord(x.symbol)!.root === c.root);
  if (d) {
    const base = parseChord(d.symbol)!.suffix;
    const minor = c.suffix.startsWith('m') && !c.suffix.startsWith('maj');
    if (c.suffix === base) return d.numeral;
    if (base === 'm' && minor) return d.numeral + c.suffix.slice(1);
    if (base === '' && !minor && c.suffix !== 'dim' && c.suffix !== 'aug') return d.numeral + c.suffix;
    if (base === 'dim' && c.suffix === 'm7b5') return d.numeral.replace('°', 'ø') + '7';
  }
  const loose = colorChords(key).find((x) => parseChord(x.symbol)?.root === c.root);
  return loose && parseChord(loose.symbol)!.suffix === c.suffix ? loose.numeral : null;
}
