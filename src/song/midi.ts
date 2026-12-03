/**
 * MIDI export: the whole song in its song order, with the melody on one track
 * and the chords on another, so it opens in any music program (DAW). The
 * backing band (piano, bass, drums, pad) follows on tracks of its own, so
 * each can be muted or given a different sound there.
 */
import { Midi } from '@tonejs/midi';
import { chordLow, TICKS_PER_BEAT, type Song } from './model';
import { sectionLength } from './melody';
import { chordPitches } from '../music/chords';
import { saveFile } from './save';
import { arrangeSong } from './arrange';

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
      for (const pitch of chordPitches(c.symbol, chordLow(song.meta))) {
        chords.addNote({ midi: pitch, ticks: (offset + c.tick) * scale, durationTicks: c.dur * scale, velocity: 0.55 });
      }
    }
    offset += sectionLength(section, song.meta);
  }

  // The backing band. General MIDI sounds: 0 piano, 33 fingered bass, 89 warm pad; drums on channel 10 (9 from 0).
  const { parts } = arrangeSong(song);
  const bandTracks = [
    { part: 'piano', name: 'Band: piano', channel: 2, program: 0 },
    { part: 'bass', name: 'Band: bass', channel: 3, program: 33 },
    { part: 'drums', name: 'Band: drums', channel: 9, program: 0 },
    { part: 'pad', name: 'Band: pad', channel: 4, program: 89 },
  ] as const;
  for (const t of bandTracks) {
    if (parts[t.part].length === 0) continue;
    const track = midi.addTrack();
    track.name = t.name;
    track.channel = t.channel;
    track.instrument.number = t.program;
    for (const n of parts[t.part]) {
      track.addNote({ midi: n.pitch, ticks: n.tick * scale, durationTicks: n.dur * scale, velocity: n.velocity });
    }
  }
  return midi.toArray();
}

export function downloadMidi(song: Song, fileBase: string): Promise<void> {
  const data = songToMidi(song);
  return saveFile(`${fileBase}.mid`, new Blob([data.slice().buffer as ArrayBuffer], { type: 'audio/midi' }));
}
