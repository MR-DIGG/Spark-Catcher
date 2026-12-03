/**
 * Editing a section's chords. In this version a section has at most one chord
 * per bar, which covers most songwriting; split bars can come later.
 */
import type { Chord } from './model';

/** The chord symbol in each bar, or '' for an empty bar. */
export function chordsByBar(chords: Chord[], bars: number, barTicks: number): string[] {
  const out = Array<string>(bars).fill('');
  for (const c of chords) {
    const bar = Math.floor(c.tick / barTicks);
    if (bar >= 0 && bar < bars) out[bar] = c.symbol;
  }
  return out;
}

/** Turns a list of chord symbols per bar back into chords. Empty bars are skipped. */
export function chordsFromBars(symbols: string[], barTicks: number): Chord[] {
  return symbols.flatMap((symbol, bar) => (symbol ? [{ tick: bar * barTicks, dur: barTicks, symbol }] : []));
}

export function setBarChord(chords: Chord[], bars: number, barTicks: number, bar: number, symbol: string): Chord[] {
  const list = chordsByBar(chords, bars, barTicks);
  if (bar < 0 || bar >= bars) return chords;
  list[bar] = symbol;
  return chordsFromBars(list, barTicks);
}

/**
 * A bar's chords: one for the whole bar, or two when the bar is split in half
 * (the second starting on the middle strong beat, such as beat 3 in 4/4).
 */
export interface BarChords {
  split: boolean;
  /** The chord for the whole bar, or its first half. '' for none. */
  first: string;
  /** The chord for the second half of a split bar. */
  second: string;
}

/** Where a bar is split, in ticks from the start of the bar: the middle strong beat. */
export function splitPoint(beatsPerBar: number, beatTicks: number): number {
  return Math.max(1, Math.ceil(beatsPerBar / 2)) * beatTicks;
}

function symbolAt(chords: Chord[], tick: number): string {
  return chords.find((c) => tick >= c.tick && tick < c.tick + c.dur)?.symbol ?? '';
}

/** Reads a section's chords bar by bar. */
export function readBars(chords: Chord[], bars: number, barTicks: number, split: number): BarChords[] {
  return Array.from({ length: bars }, (_, b) => {
    const start = b * barTicks;
    const inBar = chords.filter((c) => c.tick < start + barTicks && c.tick + c.dur > start);
    const isSplit = inBar.some((c) => c.tick > start || c.tick + c.dur < start + barTicks);
    return { split: isSplit, first: symbolAt(chords, start), second: isSplit ? symbolAt(chords, start + split) : '' };
  });
}

/** Turns bars back into chords. Empty halves and bars have no chord. */
export function writeBars(bars: BarChords[], barTicks: number, split: number): Chord[] {
  const out: Chord[] = [];
  bars.forEach((b, i) => {
    const start = i * barTicks;
    if (!b.split) {
      if (b.first) out.push({ tick: start, dur: barTicks, symbol: b.first });
      return;
    }
    if (b.first) out.push({ tick: start, dur: split, symbol: b.first });
    if (b.second) out.push({ tick: start + split, dur: barTicks - split, symbol: b.second });
  });
  return out;
}
