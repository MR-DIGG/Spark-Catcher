import { describe, expect, it } from 'vitest';
import { tapsToNotes } from './tap';

// At 120 beats per minute one beat (480 ticks) lasts 0.5 seconds.
const T = 120;

describe('tap rhythm', () => {
  it('snaps taps to the grid and keeps how long each key was held', () => {
    const notes = tapsToNotes(
      [
        { down: 0.02, up: 0.45 },
        { down: 0.51, up: 0.7 },
        { down: 1.0, up: 1.9 },
      ],
      T,
      240,
      1920,
      60,
    );
    expect(notes).toEqual([
      { tick: 0, dur: 480, pitch: 60 },
      { tick: 480, dur: 240, pitch: 60 },
      { tick: 960, dur: 960, pitch: 60 },
    ]);
  });

  it('cuts a note short where the next one starts', () => {
    const notes = tapsToNotes(
      [
        { down: 0, up: 1.0 },
        { down: 0.5, up: 0.6 },
      ],
      T,
      120,
      1920,
      62,
    );
    expect(notes.map((n) => [n.tick, n.dur])).toEqual([
      [0, 480],
      [480, 120],
    ]);
  });

  it('gives a quick tap at least one grid step, and merges taps on the same step', () => {
    const notes = tapsToNotes(
      [
        { down: 0.25, up: 0.25 },
        { down: 0.26, up: 0.3 },
      ],
      T,
      240,
      1920,
      60,
    );
    expect(notes).toEqual([{ tick: 240, dur: 240, pitch: 60 }]);
  });

  it('ignores taps after the end of the section and trims the last note', () => {
    const notes = tapsToNotes(
      [
        { down: 1.5, up: 3.0 },
        { down: 2.5, up: 2.6 },
      ],
      T,
      240,
      1920,
      60,
    );
    expect(notes).toEqual([{ tick: 1440, dur: 480, pitch: 60 }]);
  });
});
