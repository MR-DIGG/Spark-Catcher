import { describe, expect, it } from 'vitest';
import { TICKS_PER_BEAT as B } from './model';
import {
  addNote,
  deleteNote,
  fitNote,
  HIGHEST_PITCH,
  replaceNote,
  sectionLength,
  snapDown,
  snapNearest,
  ticksPerBar,
  trimToLength,
} from './melody';

describe('melody editing', () => {
  it('measures bars for different time signatures', () => {
    expect(ticksPerBar({ timeSignature: [4, 4] })).toBe(4 * B);
    expect(ticksPerBar({ timeSignature: [3, 4] })).toBe(3 * B);
    expect(ticksPerBar({ timeSignature: [6, 8] })).toBe(3 * B);
    expect(sectionLength({ bars: 8 }, { timeSignature: [4, 4] })).toBe(32 * B);
  });

  it('snaps to the grid', () => {
    expect(snapDown(250, 120)).toBe(240);
    expect(snapNearest(190, 120)).toBe(240);
    expect(snapNearest(170, 120)).toBe(120);
  });

  it('keeps notes inside the section and pitch range', () => {
    expect(fitNote({ tick: 1900, dur: 480, pitch: 200 }, 1920, 120)).toEqual({
      tick: 1440,
      dur: 480,
      pitch: HIGHEST_PITCH,
    });
    expect(fitNote({ tick: -50, dur: 0, pitch: 60 }, 1920, 120)).toEqual({ tick: 0, dur: 120, pitch: 60 });
  });

  it('adds notes in time order and replaces a note at the same spot', () => {
    let { notes } = addNote([], { tick: 480, dur: 480, pitch: 60 });
    ({ notes } = addNote(notes, { tick: 0, dur: 480, pitch: 64 }));
    expect(notes.map((n) => n.tick)).toEqual([0, 480]);
    const result = addNote(notes, { tick: 480, dur: 960, pitch: 60 });
    expect(result.notes).toHaveLength(2);
    expect(result.notes[result.index].dur).toBe(960);
  });

  it('replaces and deletes notes by position', () => {
    const notes = [
      { tick: 0, dur: 480, pitch: 60 },
      { tick: 480, dur: 480, pitch: 62 },
    ];
    const moved = replaceNote(notes, 0, { tick: 960, dur: 480, pitch: 60 });
    expect(moved.notes.map((n) => n.tick)).toEqual([480, 960]);
    expect(moved.index).toBe(1);
    expect(deleteNote(notes, 0)).toEqual([notes[1]]);
  });

  it('trims notes when a section gets shorter', () => {
    const notes = [
      { tick: 0, dur: 480, pitch: 60 },
      { tick: 1800, dur: 480, pitch: 62 },
      { tick: 2000, dur: 480, pitch: 64 },
    ];
    expect(trimToLength(notes, 1920)).toEqual([
      { tick: 0, dur: 480, pitch: 60 },
      { tick: 1800, dur: 120, pitch: 62 },
    ]);
  });
});

describe('snapNotesToGrid', () => {
  it('moves starts and ends to the nearest grid line, keeping at least one step', async () => {
    const { snapNotesToGrid } = await import('./melody');
    const notes = [
      { tick: 130, dur: 200, pitch: 60 },
      { tick: 470, dur: 20, pitch: 62 },
      { tick: 1000, dur: 100, pitch: 64 },
    ];
    expect(snapNotesToGrid(notes, 120)).toEqual([
      { tick: 120, dur: 240, pitch: 60 },
      { tick: 480, dur: 120, pitch: 62 },
      { tick: 960, dur: 120, pitch: 64 },
    ]);
    // Only the chosen notes move.
    expect(snapNotesToGrid(notes, 120, new Set([1]))[1]).toEqual({ tick: 480, dur: 120, pitch: 62 });
    expect(snapNotesToGrid(notes, 120, new Set([1]))[0]).toEqual(notes[0]);
  });
});
