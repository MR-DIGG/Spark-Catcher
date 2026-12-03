import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { Note } from '../song/model';
import { parseKey } from '../music/theory';
import { HIGHEST_PITCH } from '../song/melody';
import { KEYS_WIDTH, PianoRoll, PX_PER_TICK, ROW_HEIGHT, type RollTool } from './PianoRoll';

afterEach(cleanup);

function Harness({ initial = [] as Note[], scaleLock = false, onCommit = vi.fn(), tool = undefined as RollTool | undefined }) {
  const [notes, setNotes] = useState(initial);
  return (
    <PianoRoll
      notes={notes}
      lengthTicks={1920 * 2}
      ticksPerBar={1920}
      beatTicks={480}
      grid={120}
      noteLength={480}
      musicKey={parseKey('C major')}
      scaleLock={scaleLock}
      playheadTick={null}
      onCommit={(n) => {
        onCommit(n);
        setNotes(n);
      }}
      onPreview={() => {}}
      tool={tool}
    />
  );
}

/** Screen position of a tick and row (jsdom places the svg at 0,0). */
const at = (tick: number, row: number) => ({
  clientX: KEYS_WIDTH + tick * PX_PER_TICK + 2,
  clientY: row * ROW_HEIGHT + ROW_HEIGHT / 2,
  button: 0,
  pointerId: 1,
});

function rowCell(row: number) {
  return document.querySelectorAll('.row')[row] as Element;
}

describe('PianoRoll', () => {
  it('adds a note where you click, snapped to the grid', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const svg = screen.getByRole('application');
    fireEvent.pointerDown(rowCell(0), at(500, 0));
    fireEvent.pointerUp(svg, at(500, 0));
    expect(onCommit).toHaveBeenCalledWith([{ tick: 480, dur: 480, pitch: HIGHEST_PITCH }]);
  });

  it('moves a note by dragging it', () => {
    const onCommit = vi.fn();
    render(<Harness initial={[{ tick: 0, dur: 480, pitch: HIGHEST_PITCH }]} onCommit={onCommit} />);
    const svg = screen.getByRole('application');
    const note = document.querySelector('.note')!;
    fireEvent.pointerDown(note, at(0, 0));
    fireEvent.pointerMove(svg, at(960, 2));
    fireEvent.pointerUp(svg, at(960, 2));
    expect(onCommit).toHaveBeenLastCalledWith([{ tick: 960, dur: 480, pitch: HIGHEST_PITCH - 2 }]);
  });

  it('changes a note length by dragging its right edge', () => {
    const onCommit = vi.fn();
    render(<Harness initial={[{ tick: 0, dur: 480, pitch: HIGHEST_PITCH }]} onCommit={onCommit} />);
    const svg = screen.getByRole('application');
    const edge = { ...at(480, 0), clientX: KEYS_WIDTH + 480 * PX_PER_TICK - 2 };
    fireEvent.pointerDown(document.querySelector('.note')!, edge);
    fireEvent.pointerMove(svg, { ...edge, clientX: edge.clientX + 480 * PX_PER_TICK });
    fireEvent.pointerUp(svg, edge);
    expect(onCommit).toHaveBeenLastCalledWith([{ tick: 0, dur: 960, pitch: HIGHEST_PITCH }]);
  });

  it('deletes the selected note with the Delete key', () => {
    const onCommit = vi.fn();
    render(<Harness initial={[{ tick: 0, dur: 480, pitch: 60 }]} onCommit={onCommit} />);
    const svg = screen.getByRole('application');
    const note = document.querySelector('.note')!;
    fireEvent.pointerDown(note, at(0, 0));
    fireEvent.pointerUp(svg, at(0, 0));
    fireEvent.keyDown(svg, { key: 'Delete' });
    expect(onCommit).toHaveBeenLastCalledWith([]);
  });

  it('with the select tool, a dragged box selects several notes, which then move and delete together', () => {
    const onCommit = vi.fn();
    const P = HIGHEST_PITCH;
    render(
      <Harness
        tool="select"
        onCommit={onCommit}
        initial={[
          { tick: 0, dur: 480, pitch: P },
          { tick: 480, dur: 480, pitch: P - 1 },
          { tick: 1920, dur: 480, pitch: P },
        ]}
      />,
    );
    const svg = screen.getByRole('application');
    // Drag a box over the first two notes only.
    fireEvent.pointerDown(rowCell(3), at(0, 3));
    fireEvent.pointerMove(svg, at(1000, 0));
    fireEvent.pointerUp(svg, at(1000, 0));
    expect(document.querySelectorAll('.note.selected')).toHaveLength(2);
    expect(onCommit).not.toHaveBeenCalled();
    // Dragging one of them moves both, a beat later.
    const notes = document.querySelectorAll('.note');
    fireEvent.pointerDown(notes[0], at(0, 0));
    fireEvent.pointerMove(svg, at(480, 0));
    fireEvent.pointerUp(svg, at(480, 0));
    expect(onCommit).toHaveBeenLastCalledWith([
      { tick: 480, dur: 480, pitch: P },
      { tick: 960, dur: 480, pitch: P - 1 },
      { tick: 1920, dur: 480, pitch: P },
    ]);
    // Delete removes both selected notes.
    fireEvent.keyDown(svg, { key: 'Delete' });
    expect(onCommit).toHaveBeenLastCalledWith([{ tick: 1920, dur: 480, pitch: P }]);
  });

  it('copies, pastes, duplicates and moves notes an octave with the keyboard', () => {
    const onCommit = vi.fn();
    const P = HIGHEST_PITCH - 12;
    render(<Harness tool="select" onCommit={onCommit} initial={[{ tick: 0, dur: 480, pitch: P }, { tick: 480, dur: 240, pitch: P - 2 }]} />);
    const svg = screen.getByRole('application');
    fireEvent.keyDown(svg, { key: 'a', ctrlKey: true });
    fireEvent.keyDown(svg, { key: 'd', ctrlKey: true });
    expect(onCommit).toHaveBeenLastCalledWith([
      { tick: 0, dur: 480, pitch: P },
      { tick: 480, dur: 240, pitch: P - 2 },
      { tick: 720, dur: 480, pitch: P },
      { tick: 1200, dur: 240, pitch: P - 2 },
    ]);
    // The copies are selected: Shift+Up moves them an octave.
    fireEvent.keyDown(svg, { key: 'ArrowUp', shiftKey: true });
    expect(onCommit.mock.lastCall![0].slice(2)).toEqual([
      { tick: 720, dur: 480, pitch: P + 12 },
      { tick: 1200, dur: 240, pitch: P + 10 },
    ]);
    // Cut removes them; paste puts them back at the playhead (0 here, replacing what starts there).
    fireEvent.keyDown(svg, { key: 'x', ctrlKey: true });
    expect(onCommit.mock.lastCall![0]).toHaveLength(2);
    fireEvent.keyDown(svg, { key: 'v', ctrlKey: true });
    expect(onCommit.mock.lastCall![0]).toContainEqual({ tick: 0, dur: 480, pitch: P + 12 });
  });

  it('removes a note on right-click', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} initial={[{ tick: 0, dur: 480, pitch: HIGHEST_PITCH }]} />);
    fireEvent.contextMenu(document.querySelector('.note')!);
    expect(onCommit).toHaveBeenLastCalledWith([]);
  });

  it('with scale lock, shows only the notes in the key', () => {
    render(<Harness scaleLock />);
    const labels = [...document.querySelectorAll('.key-label')].map((t) => t.textContent!.replace(/\d/g, ''));
    expect(new Set(labels)).toEqual(new Set(['C', 'D', 'E', 'F', 'G', 'A', 'B']));
  });

  it('with scale lock, a click on a row adds an in-key note', () => {
    const onCommit = vi.fn();
    render(<Harness scaleLock onCommit={onCommit} />);
    const svg = screen.getByRole('application');
    fireEvent.pointerDown(rowCell(1), at(0, 1));
    fireEvent.pointerUp(svg, at(0, 1));
    // Rows from the top in C major: C7 (96), B6 (95).
    expect(onCommit).toHaveBeenCalledWith([{ tick: 0, dur: 480, pitch: 95 }]);
  });
});

describe('tracePath', () => {
  it('draws the sung pitch as lines that break at silences and big jumps', async () => {
    const { tracePath } = await import('./PianoRoll');
    const y = (p: number) => (80 - p) * 16;
    const d = tracePath(
      [
        { tick: 0, pitch: 60 },
        { tick: 10, pitch: 60.5 },
        { tick: 20, pitch: null },
        { tick: 30, pitch: 62 },
        { tick: 40, pitch: 72 },
        { tick: 99999, pitch: 72 },
      ],
      1000,
      y,
    );
    expect(d).toBe('M0.0 320.0L1.0 312.0M3.0 288.0M4.0 128.0');
  });
});

describe('PianoRoll with chords', () => {
  it('marks notes that clash with their chord, and passing notes', () => {
    render(
      <PianoRoll
        notes={[
          { tick: 0, dur: 480, pitch: 64 },
          { tick: 480, dur: 240, pitch: 62 },
          { tick: 960, dur: 960, pitch: 65 },
        ]}
        lengthTicks={1920}
        ticksPerBar={1920}
        beatTicks={480}
        grid={120}
        noteLength={480}
        musicKey={parseKey('C major')}
        scaleLock={false}
        playheadTick={null}
        onCommit={() => {}}
        onPreview={() => {}}
        chords={[{ tick: 0, dur: 1920, symbol: 'C' }]}
      />,
    );
    expect(screen.getByLabelText('Note E4')).toBeTruthy();
    expect(screen.getByLabelText('Note D4 (passing note over C)').getAttribute('class')).toContain('fit-passing');
    expect(screen.getByLabelText('Note F4 (clashes with C)').getAttribute('class')).toContain('fit-clash');
  });
});
