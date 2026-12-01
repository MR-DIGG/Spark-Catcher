/**
 * Word sounds: syllables, stress and rhymes, from a list of the 20,000 most
 * common English words with their pronunciations (see words.txt and
 * scripts/build-word-data.py; sources: CMU Pronouncing Dictionary, and
 * wordfreq for how common each word is).
 */
import { countSyllables } from './syllables';

export interface WordSound {
  word: string;
  /** One digit per syllable: 1 main stress, 2 lighter stress, 0 unstressed. */
  stress: string;
  /** The sounds from the last stressed vowel to the end ("tonight" → "AY T"). Words rhyme when these match. */
  rhyme: string;
  /** 0 for the most common word. */
  rank: number;
}

export interface WordList {
  get(word: string): WordSound | undefined;
  /** Words with the same rhyme sound, most common first. */
  byRhyme(rhyme: string): WordSound[];
  all(): WordSound[];
}

export function parseWordList(text: string): WordList {
  const map = new Map<string, WordSound>();
  const rhymes = new Map<string, WordSound[]>();
  const list: WordSound[] = [];
  text.split('\n').forEach((line, rank) => {
    const first = line.indexOf(' ');
    const second = line.indexOf(' ', first + 1);
    if (first < 0 || second < 0) return;
    const sound = { word: line.slice(0, first), stress: line.slice(first + 1, second), rhyme: line.slice(second + 1), rank };
    map.set(sound.word, sound);
    list.push(sound);
    const group = rhymes.get(sound.rhyme);
    if (group) group.push(sound);
    else rhymes.set(sound.rhyme, [sound]);
  });
  return { get: (w) => map.get(w), byRhyme: (r) => rhymes.get(r) ?? [], all: () => list };
}

let loading: Promise<WordList> | null = null;

/** Loads the word list (about 400 KB) the first time it is needed. */
export function loadWords(): Promise<WordList> {
  loading ??= import('./words.txt?raw').then((m) => parseWordList(m.default));
  return loading;
}

/** A word as it is looked up: lower case, curly apostrophes made straight, punctuation removed. */
export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z']/g, '')
    .replace(/^'+|'+$/g, '');
}

/** Syllables in a word: from the dictionary when it knows the word, otherwise by spelling rules. */
export function syllablesOf(word: string, words: WordList | null): number {
  if (word.includes('-')) return countSyllables(word);
  const known = words?.get(normalizeWord(word));
  return known ? known.stress.length : countSyllables(word);
}

/** Sound groups for near rhymes: endings in the same group sound alike ("night" and "side"). */
const SOUND_GROUPS: Record<string, string> = {
  M: 'nasal', N: 'nasal', NG: 'nasal',
  P: 'stop', B: 'stop', T: 'stop', D: 'stop', K: 'stop', G: 'stop',
  F: 'fric', V: 'fric', TH: 'fric', DH: 'fric', S: 'fric', Z: 'fric', SH: 'fric', ZH: 'fric', CH: 'fric', JH: 'fric',
  L: 'liquid', R: 'liquid',
};

export interface Rhymes {
  perfect: string[];
  near: string[];
}

/**
 * Rhymes for a word: perfect rhymes (the same sounds from the stressed vowel
 * on: "night" – "light") and near rhymes (the same vowel and a similar ending:
 * "night" – "side"), most common words first.
 */
export function rhymesFor(word: string, words: WordList, limit = 24): Rhymes | null {
  const sound = words.get(normalizeWord(word));
  if (!sound) return null;
  const perfect = words
    .byRhyme(sound.rhyme)
    .filter((w) => w.word !== sound.word && !w.word.endsWith(sound.word) && !sound.word.endsWith(w.word))
    .slice(0, limit)
    .map((w) => w.word);
  const [vowel, ...rest] = sound.rhyme.split(' ');
  const lastGroup = rest.length ? SOUND_GROUPS[rest[rest.length - 1]] ?? rest[rest.length - 1] : 'open';
  const near: string[] = [];
  for (const w of words.all()) {
    if (near.length >= limit) break;
    if (w.rhyme === sound.rhyme || w.word === sound.word) continue;
    const [v, ...r] = w.rhyme.split(' ');
    if (v !== vowel) continue;
    const g = r.length ? SOUND_GROUPS[r[r.length - 1]] ?? r[r.length - 1] : 'open';
    if (g === lastGroup && Math.abs(r.length - rest.length) <= 1) near.push(w.word);
  }
  return { perfect, near };
}

/**
 * Rhyme scheme of some lines, by their last words: lines that rhyme get the
 * same letter ("A B A B"). Lines with no words, or a last word the list does
 * not know, get "?" or "".
 */
export function rhymeScheme(lines: string[], words: WordList): string[] {
  const letters = new Map<string, string>();
  return lines.map((line) => {
    const last = line.trim().split(/\s+/).filter((w) => /[a-z]/i.test(w)).pop();
    if (!last) return '';
    const sound = words.get(normalizeWord(last));
    if (!sound) return '?';
    if (!letters.has(sound.rhyme)) letters.set(sound.rhyme, String.fromCharCode(65 + letters.size));
    return letters.get(sound.rhyme)!;
  });
}
