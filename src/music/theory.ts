/**
 * Small music theory helpers: note names, keys and scales.
 * Pitches are MIDI numbers (60 = middle C). A "pitch class" is the note
 * ignoring octave, from 0 (C) to 11 (B).
 */

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Steps (in semitones from the key note) of the major and natural minor scales. */
const SCALE_STEPS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
} as const;

export type Mode = keyof typeof SCALE_STEPS;

export interface Key {
  tonic: number;
  mode: Mode;
  /** Whether this key is written with flats (Bb, Eb...) rather than sharps. */
  flats: boolean;
}

/** Reads a note name such as "C", "F#" or "Bb" into a pitch class. */
export function parsePitchClass(name: string): number | null {
  const m = /^([A-G])([#b]?)$/.exec(name.trim());
  if (!m) return null;
  const shift = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (LETTER_PC[m[1]] + shift + 12) % 12;
}

/** Reads a key such as "A minor" or "Eb major". Returns null for an empty or unknown key. */
export function parseKey(text: string): Key | null {
  const m = /^\s*([A-G][#b]?)\s+(major|minor)\s*$/.exec(text);
  if (!m) return null;
  const tonic = parsePitchClass(m[1]);
  if (tonic === null) return null;
  const mode = m[2] as Mode;
  // Keys written with flats: F major and every key with a flat in its name,
  // plus the minor keys that share their notes (D, G, C, F minor).
  const flats = m[1].includes('b') || (mode === 'major' ? m[1] === 'F' : ['D', 'G', 'C', 'F'].includes(m[1]));
  return { tonic, mode, flats };
}

/** The seven pitch classes of a key's scale. */
export function scalePitchClasses(key: Key): number[] {
  return SCALE_STEPS[key.mode].map((step) => (key.tonic + step) % 12);
}

export function isInScale(pitch: number, key: Key): boolean {
  return scalePitchClasses(key).includes(((pitch % 12) + 12) % 12);
}

/** A readable name for a MIDI pitch, such as "C4" (middle C) or "Bb3". */
export function pitchName(pitch: number, flats = false): string {
  const names = flats ? FLAT_NAMES : SHARP_NAMES;
  const octave = Math.floor(pitch / 12) - 1;
  return `${names[((pitch % 12) + 12) % 12]}${octave}`;
}

export function isBlackKey(pitch: number): boolean {
  return [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
}

/** Frequency in hertz of a MIDI pitch (A4 = 69 = 440 Hz). */
export function pitchToFrequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}
