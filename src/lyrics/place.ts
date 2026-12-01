/**
 * Putting lyric syllables on melody notes: one syllable per note, in order.
 */
import type { Note } from '../song/model';
import { sortNotes } from '../song/melody';

export interface Placement {
  notes: Note[];
  /** Syllables left over because there were more syllables than notes. */
  leftover: string[];
  /** Notes that got no syllable because there were more notes than syllables. */
  emptyNotes: number;
}

export function placeSyllables(notes: Note[], syllables: string[]): Placement {
  const sorted = sortNotes(notes);
  const placed = sorted.map((n, i) => {
    const { syllable: _old, ...rest } = n;
    return i < syllables.length ? { ...rest, syllable: syllables[i] } : rest;
  });
  return {
    notes: placed,
    leftover: syllables.slice(sorted.length),
    emptyNotes: Math.max(0, sorted.length - syllables.length),
  };
}

/** The same notes with no syllables. */
export function clearSyllables(notes: Note[]): Note[] {
  return notes.map(({ syllable: _s, ...rest }) => rest);
}
