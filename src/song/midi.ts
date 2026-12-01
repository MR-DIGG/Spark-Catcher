/**
 * MIDI export: the whole song in its song order, with the melody on one track
 * and the chords on another, so it opens in any music program (DAW).
 */
import { Midi } from '@tonejs/midi';
import { TICKS_PER_BEAT, type Song } from './model';
import { sectionLength } from './melody';
import { chordPitches } from '../music/chords';

export function songToMidi(song: Song): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(song.meta.tempo);
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: [...song.meta.timeSignature] });
  midi.header.name = song.title;
  // @tonejs/midi uses 480 ticks per quarter note, the same as the song format.
  const scale = midi.header.ppq / TICKS_PER_BEAT;

  const melody = midi.addTrack();
  melody.name = 'Melody';
  melody.instrument.number = 0; // Acoustic grand piano
  const chords = midi.addTrack();
  chords.name = 'Chords';
  chords.channel = 1;
  chords.instrument.number = 0;

  const sections = new Map(song.sections.map((s) => [s.id, s]));
  let offset = 0;
  for (const id of song.form) {
    const section = sections.get(id);
    if (!section) continue;
    for (const n of section.melody) {
      melody.addNote({ midi: n.pitch, ticks: (offset + n.tick) * scale, durationTicks: n.dur * scale, velocity: 0.8 });
    }
    for (const c of section.chords) {
      for (const pitch of chordPitches(c.symbol)) {
        chords.addNote({ midi: pitch, ticks: (offset + c.tick) * scale, durationTicks: c.dur * scale, velocity: 0.55 });
      }
    }
    offset += sectionLength(section, song.meta);
  }
  return midi.toArray();
}

export function downloadMidi(song: Song, fileBase: string): void {
  const data = songToMidi(song);
  const blob = new Blob([data.slice().buffer as ArrayBuffer], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileBase}.mid`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
