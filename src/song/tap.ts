/**
 * Tap rhythm: the user taps (presses and releases a key) along with a click
 * track, and each tap becomes a note. Pitches are set afterwards, so the hard
 * part (rhythm and pitch at once) becomes two easy steps.
 */
import { TICKS_PER_BEAT, type Note } from './model';
import { snapNearest } from './melody';

export interface Tap {
  /** Seconds from the start of bar 1 when the key went down. */
  down: number;
  /** Seconds from the start of bar 1 when the key came up. */
  up: number;
}

/**
 * Turns taps into notes snapped to the grid. Notes never overlap (a note ends
 * where the next one starts), are at least one grid step long, and stay
 * inside the section.
 */
export function tapsToNotes(taps: Tap[], tempo: number, grid: number, length: number, pitch: number): Note[] {
  const ticksPerSecond = (tempo / 60) * TICKS_PER_BEAT;
  const raw = [...taps]
    .sort((a, b) => a.down - b.down)
    .map((t) => ({
      tick: snapNearest(t.down * ticksPerSecond, grid),
      end: snapNearest(Math.max(t.up, t.down) * ticksPerSecond, grid),
    }))
    .filter((n) => n.tick >= 0 && n.tick < length);

  const notes: Note[] = [];
  for (let i = 0; i < raw.length; i++) {
    const { tick } = raw[i];
    if (notes.length && notes[notes.length - 1].tick === tick) continue; // two taps on one grid step
    const nextTick = raw.slice(i + 1).find((n) => n.tick > tick)?.tick ?? length;
    const end = Math.min(Math.max(raw[i].end, tick + grid), nextTick, length);
    notes.push({ tick, dur: Math.max(end - tick, Math.min(grid, length - tick)), pitch });
  }
  return notes;
}
