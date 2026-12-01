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
