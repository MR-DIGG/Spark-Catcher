/**
 * Stress check: in a well-set lyric, the stressed syllable of a word falls on
 * a stronger beat than its other syllables ("to-NIGHT", not "TO-night").
 * This finds words sung against their natural stress.
 */
import type { Note } from '../song/model';
import { normalizeWord, type WordList } from './words';

/** How strong a moment in the bar is: 3 the first beat, 2 the middle of a 4-beat bar, 1 other beats, 0 between beats. */
export function beatStrength(tick: number, beatTicks: number, barTicks: number): number {
  const inBar = ((tick % barTicks) + barTicks) % barTicks;
  if (inBar === 0) return 3;
  const beats = Math.round(barTicks / beatTicks);
  if (beats % 2 === 0 && beats >= 4 && inBar === barTicks / 2) return 2;
  if (inBar % beatTicks === 0) return 1;
  return 0;
}

export interface StressProblem {
  word: string;
  /** How it is sung, with the strongest-beat syllable in capitals: "BE-cause". */
  sung: string;
  /** How it is said: "be-CAUSE". */
  said: string;
  /** Index (in the sorted melody) of the word's first note. */
  noteIndex: number;
}

export function checkStress(melody: Note[], words: WordList, beatTicks: number, barTicks: number): StressProblem[] {
  const notes = [...melody].sort((a, b) => a.tick - b.tick);
  const problems: StressProblem[] = [];
  let i = 0;
  while (i < notes.length) {
    if (!notes[i].syllable) {
      i++;
      continue;
    }
    // Collect one word: syllables ending in "-" carry on to the next note with words.
    const parts: { note: Note; index: number }[] = [];
    let j = i;
    while (j < notes.length) {
      const s = notes[j].syllable;
      if (s) {
        parts.push({ note: notes[j], index: j });
        if (!s.endsWith('-')) break;
      }
      j++;
    }
    i = j + 1;
    if (parts.length < 2) continue;
    const text = parts.map((p) => p.note.syllable!.replace(/-$/, '')).join('');
    const sound = words.get(normalizeWord(text));
    if (!sound || sound.stress.length !== parts.length) continue;
    const stressed = sound.stress.indexOf('1');
    if (stressed < 0) continue;
    // Strength of each syllable's note; a long note also sounds stronger.
    const strength = parts.map((p) => beatStrength(p.note.tick, beatTicks, barTicks) + (p.note.dur >= 2 * beatTicks ? 0.5 : 0));
    const strongest = strength.indexOf(Math.max(...strength));
    if (strength[stressed] < strength[strongest] && sound.stress[strongest] === '0') {
      const pieces = parts.map((p) => p.note.syllable!.replace(/-$/, '').toLowerCase());
      problems.push({
        word: text,
        sung: pieces.map((p, k) => (k === strongest ? p.toUpperCase() : p)).join('-'),
        said: pieces.map((p, k) => (k === stressed ? p.toUpperCase() : p)).join('-'),
        noteIndex: parts[0].index,
      });
    }
  }
  return problems;
}
