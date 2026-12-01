/**
 * Typing notes with the computer keyboard.
 *
 * Without scale lock the keys form a piano: the middle letter row (A S D F G H J K)
 * are the white keys from C, and the row above (W E T Y U) the black keys.
 * With scale lock, A S D F G H J K play the 8 notes of the key's scale from its
 * key note (do re mi fa so la ti do), so every key fits the song.
 */
import { scalePitchClasses, type Key } from './theory';

const PIANO_KEYS: Record<string, number> = {
  a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12,
};
const SCALE_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'];

/**
 * The pitch a key plays, or null if the key is not a note key.
 * `octave` is the octave of the starting note: 4 is the octave of middle C.
 */
export function pitchForKey(key: string, octave: number, musicKey: Key | null, scaleLock: boolean): number | null {
  const k = key.toLowerCase();
  const base = (octave + 1) * 12;
  if (scaleLock && musicKey) {
    const degree = SCALE_KEYS.indexOf(k);
    if (degree === -1) return null;
    const pcs = scalePitchClasses(musicKey);
    if (degree === 7) return base + musicKey.tonic + 12;
    const offset = (pcs[degree] - musicKey.tonic + 12) % 12;
    return base + musicKey.tonic + offset;
  }
  return k in PIANO_KEYS ? base + PIANO_KEYS[k] : null;
}

export const OCTAVE_DOWN_KEY = 'z';
export const OCTAVE_UP_KEY = 'x';
