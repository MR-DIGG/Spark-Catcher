/**
 * The plain-text forms Truly reads and writes notes and chords in.
 *
 * Notes:  "1:1 E4 1, 1:2 D4 0.5, 1:2.5 C4 2"
 *         bar:beat, pitch (C4 is middle C), length in beats. A sung syllable
 *         may follow in quotes ("1:1 E4 1 \"love\""), and a trailing ? marks
 *         a note the app is unsure of.
 * Chords: "C | Am | F G | -"
 *         one bar at a time; two chords in a bar share it; "-" is a bar with
 *         no chord.
 */
import { TICKS_PER_BEAT, type Chord, type Note, type SongMeta } from '../../src/song/model';
import { ticksPerBar } from '../../src/song/melody';
import { parseChord } from '../../src/music/chords';
import { pitchName } from '../../src/music/theory';

export class TextError extends Error {}

export function beatTicks(meta: Pick<SongMeta, 'timeSignature'>): number {
  return Math.round(TICKS_PER_BEAT * (4 / meta.timeSignature[1]));
}

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "E4" → 64, "F#3" → 54, "Bb4" → 70, "Cb4" → 59. Null if it isn't a note name. */
export function parsePitch(text: string): number | null {
  const m = /^([A-Ga-g])(#|b|♯|♭)?(-?\d)$/.exec(text.trim());
  if (!m) return null;
  const shift = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  const pitch = (Number(m[3]) + 1) * 12 + LETTERS[m[1].toUpperCase()] + shift;
  return pitch >= 0 && pitch <= 127 ? pitch : null;
}

/** A number of beats, written like 1, 0.5, 1.5 or 1/2. */
function parseBeats(text: string): number | null {
  const frac = /^(\d+)\/(\d+)$/.exec(text);
  if (frac) return Number(frac[2]) > 0 ? Number(frac[1]) / Number(frac[2]) : null;
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

const trim = (n: number) => String(Math.round(n * 1000) / 1000);

/** Where a tick falls, as "bar:beat" (both counted from 1). */
export function position(tick: number, meta: Pick<SongMeta, 'timeSignature'>): string {
  const bar = ticksPerBar(meta);
  return `${Math.floor(tick / bar) + 1}:${trim((tick % bar) / beatTicks(meta) + 1)}`;
}

export function formatNotes(notes: Note[], meta: Pick<SongMeta, 'timeSignature'>, flats = false): string {
  return [...notes]
    .sort((a, b) => a.tick - b.tick)
    .map((n) => {
      let s = `${position(n.tick, meta)} ${pitchName(n.pitch, flats)} ${trim(n.dur / beatTicks(meta))}`;
      if (n.syllable) s += ` "${n.syllable}"`;
      if (n.unsure) s += ' ?';
      return s;
    })
    .join(', ');
}

export function parseNotes(text: string, meta: Pick<SongMeta, 'timeSignature'>): Note[] {
  const barTicks = ticksPerBar(meta);
  const beat = beatTicks(meta);
  const beatsPerBar = barTicks / beat;
  const notes: Note[] = [];
  const parts = text
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new TextError('No notes were given.');
  for (const part of parts) {
    const m = /^(\d+):(\d+(?:\.\d+)?)\s+(\S+)\s+(\S+)(?:\s+"([^"]*)")?(\s*\?)?$/.exec(part);
    const bad = () =>
      new TextError(`"${part}" isn't a note. Write each note as bar:beat pitch length, like "1:1 E4 1" (C4 is middle C, length in beats).`);
    if (!m) throw bad();
    const bar = Number(m[1]);
    const beatAt = Number(m[2]);
    const pitch = parsePitch(m[3]);
    const length = parseBeats(m[4]);
    if (pitch === null || length === null || length <= 0 || bar < 1 || beatAt < 1) throw bad();
    if (beatAt >= beatsPerBar + 1) throw new TextError(`"${part}": a bar only has ${beatsPerBar} beats.`);
    const note: Note = {
      tick: Math.round((bar - 1) * barTicks + (beatAt - 1) * beat),
      dur: Math.max(1, Math.round(length * beat)),
      pitch,
    };
    if (m[5]) note.syllable = m[5];
    if (m[6]) note.unsure = true;
    notes.push(note);
  }
  return notes.sort((a, b) => a.tick - b.tick);
}

/** Pairs of notes that sound at the same time, as readable positions. */
export function overlaps(notes: Note[], meta: Pick<SongMeta, 'timeSignature'>): string[] {
  const sorted = [...notes].sort((a, b) => a.tick - b.tick);
  const out: string[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    if (prev.tick + prev.dur > sorted[i].tick) out.push(`${position(prev.tick, meta)} and ${position(sorted[i].tick, meta)}`);
  }
  return out;
}

/** The chords of a part, one bar at a time: "C | Am | F G | -". */
export function formatChords(chords: Chord[], bars: number, meta: Pick<SongMeta, 'timeSignature'>): string {
  const barTicks = ticksPerBar(meta);
  const out: string[] = [];
  for (let b = 0; b < bars; b++) {
    const inBar = chords.filter((c) => c.tick >= b * barTicks && c.tick < (b + 1) * barTicks).sort((x, y) => x.tick - y.tick);
    out.push(inBar.length ? inBar.map((c) => c.symbol).join(' ') : '-');
  }
  return out.join(' | ');
}

/** Bars that hold at least one chord. */
export function barsWithChords(chords: Chord[], bars: number, meta: Pick<SongMeta, 'timeSignature'>): number {
  const barTicks = ticksPerBar(meta);
  let n = 0;
  for (let b = 0; b < bars; b++) if (chords.some((c) => c.tick < (b + 1) * barTicks && c.tick + c.dur > b * barTicks)) n++;
  return n;
}

/**
 * Reads "C | Am | F G" into chords from `fromBar` (counted from 1). Returns
 * the chords and the bars they cover. Chords in one bar share it, on beats.
 */
export function parseChords(
  text: string,
  fromBar: number,
  meta: Pick<SongMeta, 'timeSignature'>,
): { chords: Chord[]; firstBar: number; lastBar: number } {
  const barTicks = ticksPerBar(meta);
  const beat = beatTicks(meta);
  const beatsPerBar = Math.round(barTicks / beat);
  const bars = text.split('|').map((b) => b.trim());
  if (bars.every((b) => b === '')) throw new TextError('No chords were given.');
  const chords: Chord[] = [];
  bars.forEach((barText, i) => {
    const symbols = barText.split(/\s+/).filter((s) => s && s !== '-');
    if (symbols.length > beatsPerBar) throw new TextError(`Bar ${fromBar + i} has more chords than beats.`);
    for (const s of symbols) {
      if (!parseChord(s)) throw new TextError(`"${s}" isn't a chord Spark Catcher knows. Try names like C, Am, G7, Fmaj7 or Dsus4.`);
    }
    const start = (fromBar - 1 + i) * barTicks;
    symbols.forEach((symbol, j) => {
      const from = Math.round((j * beatsPerBar) / symbols.length) * beat;
      const to = Math.round(((j + 1) * beatsPerBar) / symbols.length) * beat;
      chords.push({ tick: start + from, dur: to - from, symbol });
    });
  });
  return { chords, firstBar: fromBar, lastBar: fromBar + bars.length - 1 };
}

/** Replaces the chords in bars first..last (from 1) with `added`; chords outside are kept (cut at the edge). */
export function replaceChordsInBars(
  existing: Chord[],
  added: Chord[],
  firstBar: number,
  lastBar: number,
  meta: Pick<SongMeta, 'timeSignature'>,
): Chord[] {
  const barTicks = ticksPerBar(meta);
  const start = (firstBar - 1) * barTicks;
  const end = lastBar * barTicks;
  const kept: Chord[] = [];
  for (const c of existing) {
    const cEnd = c.tick + c.dur;
    if (cEnd <= start || c.tick >= end) kept.push(c);
    else if (c.tick < start) kept.push({ ...c, dur: start - c.tick });
    else if (cEnd > end) kept.push({ ...c, tick: end, dur: cEnd - end });
  }
  return [...kept, ...added].sort((a, b) => a.tick - b.tick);
}
