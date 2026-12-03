/**
 * Harmony help: guessing the key of a melody, suggesting chords that fit it,
 * and saying how well each melody note fits its chord.
 */
import type { Chord, Note } from '../song/model';
import { KEYS } from '../song/keys';
import { diatonicChords, parseChord, progressionChords, PROGRESSIONS } from './chords';
import { isInScale, parseKey, type Key } from './theory';

/**
 * Key profiles from listening experiments: how well each of the 12 notes fits
 * a major or minor key, starting from the key note (Krumhansl and Kessler,
 * 1982; Krumhansl, "Cognitive Foundations of Musical Pitch", 1990).
 */
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: number[], b: number[]): number {
  const ma = a.reduce((s, x) => s + x, 0) / a.length;
  const mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

export interface KeyGuess {
  /** A key name as offered in the key picker, such as "Eb major". */
  name: string;
  /** How well the melody matches the key, from -1 to 1. */
  score: number;
}

/**
 * Guesses the key of a melody (the Krumhansl-Schmuckler method): count how
 * long each of the 12 notes sounds, and compare that with the profile of
 * each of the 24 major and minor keys. Best match first.
 */
export function guessKey(notes: Pick<Note, 'pitch' | 'dur'>[]): KeyGuess[] {
  if (notes.length === 0) return [];
  const histogram = new Array<number>(12).fill(0);
  for (const n of notes) histogram[((n.pitch % 12) + 12) % 12] += n.dur;
  const guesses: KeyGuess[] = [];
  for (const name of KEYS) {
    const key = parseKey(name)!;
    const profile = key.mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE;
    const rotated = histogram.map((_, pc) => histogram[(pc + key.tonic) % 12]);
    guesses.push({ name, score: correlation(rotated, profile) });
  }
  return guesses.sort((a, b) => b.score - a.score);
}

export type NoteFit = 'chord' | 'passing' | 'clash';

/**
 * How a melody note fits the chord under it:
 * - chord: the note is in the chord;
 * - passing: not in the chord, but in the key and short or a step away,
 *   which sounds like normal movement;
 * - clash: out of the key, or held a semitone away from a chord note, which
 *   usually sounds wrong.
 */
export function noteFit(note: Pick<Note, 'pitch' | 'dur'>, chordSymbol: string, key: Key | null, beatTicks: number): NoteFit | null {
  const chord = parseChord(chordSymbol);
  if (!chord) return null;
  const pc = ((note.pitch % 12) + 12) % 12;
  const tones = chord.intervals.map((i) => (chord.root + i) % 12);
  if (tones.includes(pc)) return 'chord';
  if (key && !isInScale(note.pitch, key)) return 'clash';
  const semitoneAway = tones.some((t) => (pc - t + 12) % 12 === 1 || (t - pc + 12) % 12 === 1);
  if (semitoneAway && note.dur >= beatTicks) return 'clash';
  return 'passing';
}

/** The chord sounding at a tick, from a list of chords. */
export function chordAt(chords: Chord[], tick: number): Chord | null {
  return chords.find((c) => tick >= c.tick && tick < c.tick + c.dur) ?? null;
}

/**
 * How likely one chord is to follow another in pop, rock and folk songs, by
 * scale degree (1 to 7). These are rough weights from common practice
 * (strong moves like V→I and IV→I score high), not measured statistics.
 */
const MOVES: Record<number, Partial<Record<number, number>>> = {
  1: { 1: 0.5, 4: 1, 5: 1, 6: 0.9, 2: 0.5, 3: 0.3 },
  2: { 5: 1, 4: 0.5, 1: 0.3, 2: 0.4 },
  3: { 6: 0.9, 4: 0.8, 2: 0.3, 3: 0.3 },
  4: { 1: 1, 5: 1, 4: 0.5, 6: 0.5, 2: 0.4 },
  5: { 1: 1, 6: 0.8, 4: 0.6, 5: 0.5 },
  6: { 4: 1, 5: 0.7, 2: 0.6, 1: 0.4, 3: 0.4, 6: 0.4 },
  7: { 1: 1, 6: 0.3 },
};
/** Minor keys: degrees 3, 6 and 7 are the major chords (III, VI, VII) much used in pop. */
const MINOR_MOVES: Record<number, Partial<Record<number, number>>> = {
  1: { 1: 0.5, 6: 1, 7: 0.9, 4: 0.9, 3: 0.7, 5: 0.6 },
  2: { 5: 1, 1: 0.4 },
  3: { 7: 1, 6: 0.9, 4: 0.6, 1: 0.5 },
  4: { 1: 1, 5: 0.7, 7: 0.6, 6: 0.5, 4: 0.4 },
  5: { 1: 1, 6: 0.7, 4: 0.4 },
  6: { 7: 1, 3: 0.8, 4: 0.7, 1: 0.6, 5: 0.6, 6: 0.4 },
  7: { 1: 1, 3: 0.9, 6: 0.7, 4: 0.5, 7: 0.3 },
};

function moveScore(key: Key, from: number, to: number): number {
  const table = key.mode === 'major' ? MOVES : MINOR_MOVES;
  return table[from]?.[to] ?? 0.1;
}

/** How well the melody in one bar fits a chord: 1 is perfect, below 0 clashes. */
export function barFit(melody: Note[], start: number, end: number, chordSymbol: string, key: Key, beatTicks: number): number | null {
  let total = 0;
  let weight = 0;
  for (const n of melody) {
    const from = Math.max(start, n.tick);
    const to = Math.min(end, n.tick + n.dur);
    if (to <= from) continue;
    // Notes on the first beat of the bar, and long notes, decide the chord most.
    const w = (to - from) * (n.tick === start ? 2 : n.tick % beatTicks === 0 ? 1.3 : 1);
    const fit = noteFit({ pitch: n.pitch, dur: to - from }, chordSymbol, key, beatTicks);
    total += w * (fit === 'chord' ? 1 : fit === 'passing' ? 0.1 : -1);
    weight += w;
  }
  return weight ? total / weight : null;
}

export interface ChordSuggestion {
  name: string;
  /** One chord symbol per bar. */
  symbols: string[];
  /** Share of the melody (weighted by length) that fits the chords well, 0 to 1. */
  fit: number;
  score: number;
}

/**
 * Suggests up to `count` chord progressions for a section: some that follow
 * the melody bar by bar, and well-known progressions that happen to fit it.
 */
export function suggestChords(
  melody: Note[],
  key: Key,
  bars: number,
  barTicks: number,
  beatTicks: number,
  count = 4,
): ChordSuggestion[] {
  const chords = diatonicChords(key);
  // Fit of each chord (by degree) in each bar.
  const fits = Array.from({ length: bars }, (_, b) =>
    chords.map((c) => barFit(melody, b * barTicks, (b + 1) * barTicks, c.symbol, key, beatTicks)),
  );

  const scoreOf = (degrees: number[]): { score: number; fit: number } => {
    let score = 0;
    let fitSum = 0;
    let fitBars = 0;
    degrees.forEach((d, b) => {
      const f = fits[b][d - 1];
      if (f !== null) {
        score += 3 * f;
        fitSum += Math.max(0, f);
        fitBars++;
      }
      if (b > 0) score += moveScore(key, degrees[b - 1], d);
      // The diminished chord is rare in these styles.
      if (key.mode === 'major' ? d === 7 : d === 2) score -= 1;
    });
    // Sections usually start on the home chord, and end on it or on V.
    if (degrees[0] === 1) score += 0.8;
    const last = degrees[degrees.length - 1];
    if (last === 1) score += 0.6;
    else if (last === 5) score += 0.4;
    return { score, fit: fitBars ? fitSum / fitBars : 1 };
  };

  // Best progressions following the melody: a beam search over the bars.
  type Path = { degrees: number[]; score: number };
  let beam: Path[] = [{ degrees: [], score: 0 }];
  for (let b = 0; b < bars; b++) {
    const next: Path[] = [];
    for (const p of beam) {
      for (let d = 1; d <= 7; d++) {
        const degrees = [...p.degrees, d];
        next.push({ degrees, score: scoreOf(degrees).score });
      }
    }
    beam = next.sort((a, b2) => b2.score - a.score).slice(0, 40);
  }

  const out: ChordSuggestion[] = [];
  const seen = new Set<string>();
  const add = (name: string, degrees: number[]) => {
    const symbols = degrees.map((d) => chords[d - 1].symbol);
    const id = symbols.join(' ');
    if (seen.has(id)) return;
    seen.add(id);
    const { score, fit } = scoreOf(degrees);
    out.push({ name, symbols, fit, score });
  };

  // Well-known progressions, scored the same way.
  const templates: ChordSuggestion[] = [];
  for (const p of PROGRESSIONS[key.mode]) {
    const symbols = progressionChords(key, p, bars);
    const degrees = symbols.map((s) => chords.findIndex((c) => c.symbol === s) + 1);
    const { score, fit } = scoreOf(degrees);
    templates.push({ name: p.name, symbols, fit, score });
  }
  templates.sort((a, b) => b.score - a.score);

  // Two that follow the melody most closely, then the best-fitting well-known ones.
  for (const p of beam) {
    if (out.length >= Math.max(1, count - 2)) break;
    add(out.length === 0 ? 'Follows your melody' : 'Follows your melody (another option)', p.degrees);
  }
  for (const t of templates) {
    if (out.length >= count) break;
    const degrees = t.symbols.map((s) => chords.findIndex((c) => c.symbol === s) + 1);
    add(t.name, degrees);
  }
  return out;
}

/**
 * The strong beats of a bar, in ticks from its start: always beat 1, and the
 * middle beat in longer bars (beat 3 in 4/4, beat 4 in 6/8).
 */
export function strongBeats(beatsPerBar: number, beatTicks: number): number[] {
  return beatsPerBar >= 4 ? [0, Math.ceil(beatsPerBar / 2) * beatTicks] : [0];
}

/** The index of the melody note sounding at a tick, or -1. */
export function noteAt(melody: Note[], tick: number): number {
  return melody.findIndex((n) => tick >= n.tick && tick < n.tick + n.dur);
}
