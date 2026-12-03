import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { Chord, Section, SongMeta } from '../song/model';
import { ChordEditor } from './ChordEditor';

vi.mock('../audio/player', () => ({
  playBand: vi.fn(async () => {}),
  previewChord: vi.fn(async () => {}),
  previewPitch: vi.fn(async () => {}),
  stopPlayback: vi.fn(),
}));

afterEach(cleanup);

const Q = 480;
const melody = [
  { tick: 0, dur: 2 * Q, pitch: 64 }, // E on beat 1
  { tick: 2 * Q, dur: 2 * Q, pitch: 67 }, // G on beat 3
  { tick: 4 * Q, dur: 4 * Q, pitch: 65 }, // F, bar 2
];

function Harness({ onChange = vi.fn(), onOctave = vi.fn() }) {
  const [chords, setChords] = useState<Chord[]>([]);
  const section: Section = { id: 's', type: 'verse', name: 'Verse', bars: 2, locked: false, melody, chords, lyrics: [] };
  const meta: SongMeta = { tempo: 100, timeSignature: [4, 4], key: 'C major', genre: 'pop' };
  return (
    <ChordEditor
      section={section}
      meta={meta}
      onChangeChords={(c) => {
        onChange(c);
        setChords(c);
      }}
      onChangeOctave={onOctave}
    />
  );
}

describe('ChordEditor', () => {
  it('shows the strong-beat notes of the chosen bar', () => {
    render(<Harness />);
    expect(screen.getByText(/Strong-beat notes/)).toBeTruthy();
    expect(screen.getAllByLabelText(/strong beat/).length).toBe(3);
  });

  it('puts a key chord in the chosen bar, with its numeral', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Bar 2: no chord'));
    fireEvent.click(screen.getByTitle(/^F: F A C/));
    expect(onChange).toHaveBeenLastCalledWith([{ tick: 4 * Q, dur: 4 * Q, symbol: 'F' }]);
    expect(screen.getByLabelText('Bar 2: F')).toBeTruthy();
  });

  it('lists chords containing a clicked melody note and places one in its bar', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getAllByLabelText('Melody note F4, strong beat')[0]);
    expect(screen.getByText(/Chords with/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^DmiiF is the 3rd/ }));
    expect(onChange).toHaveBeenLastCalledWith([{ tick: 4 * Q, dur: 4 * Q, symbol: 'Dm' }]);
  });

  it('splits a bar into two chords', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByTitle(/^C: C E G/));
    fireEvent.click(screen.getByText(/Split bar/));
    expect(onChange).toHaveBeenLastCalledWith([
      { tick: 0, dur: 2 * Q, symbol: 'C' },
      { tick: 2 * Q, dur: 2 * Q, symbol: 'C' },
    ]);
  });

  it('changes the chord octave without touching chords', () => {
    const onChange = vi.fn();
    const onOctave = vi.fn();
    render(<Harness onChange={onChange} onOctave={onOctave} />);
    fireEvent.click(screen.getByLabelText('Chords higher'));
    expect(onOctave).toHaveBeenCalledWith(4);
    expect(onChange).not.toHaveBeenCalled();
  });
});
