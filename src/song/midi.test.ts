import { describe, expect, it } from 'vitest';
import { Midi } from '@tonejs/midi';
import { createSong } from './model';
import { appendToForm, updateSection } from './edit';
import { songToMidi } from './midi';

describe('MIDI export', () => {
  it('writes melody and chords in song order, with tempo', () => {
    let song = createSong('Test');
    const [verse, chorus] = song.sections;
    song = { ...song, meta: { ...song.meta, tempo: 120 } };
    song = updateSection(song, verse.id, { bars: 1, melody: [{ tick: 0, dur: 480, pitch: 60 }] });
    song = updateSection(song, chorus.id, {
      bars: 1,
      melody: [{ tick: 480, dur: 480, pitch: 67 }],
      chords: [{ tick: 0, dur: 1920, symbol: 'C' }],
    });
    song = appendToForm(song, chorus.id); // verse, chorus, chorus

    const midi = new Midi(songToMidi(song));
    expect(Math.round(midi.header.tempos[0].bpm)).toBe(120);
    const [melody, chords] = midi.tracks;
    expect(melody.name).toBe('Melody');
    expect(melody.notes.map((n) => [n.ticks, n.midi])).toEqual([
      [0, 60],
      [1920 + 480, 67],
      [3840 + 480, 67],
    ]);
    expect(chords.notes.map((n) => n.midi)).toEqual([48, 52, 55, 48, 52, 55]);
    expect(chords.notes[3].ticks).toBe(3840);
  });
});
