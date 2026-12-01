import { describe, expect, it } from 'vitest';
import { arrangeSection, arrangeSong, DRUM, styleFor } from './arrange';
import { createSection, createSong, TICKS_PER_BEAT, type Section, type SongMeta } from './model';

const BAR = TICKS_PER_BEAT * 4;
const meta = (over: Partial<SongMeta> = {}): SongMeta => ({ tempo: 100, timeSignature: [4, 4], key: 'C major', genre: 'pop', ...over });
function section(type: Section['type'], symbols: string[], bars = symbols.length, barTicks = BAR): Section {
  return { ...createSection(type, 'S'), bars, chords: symbols.map((symbol, i) => ({ tick: i * barTicks, dur: barTicks, symbol })) };
}

describe('backing band', () => {
  it('picks a style from the genre', () => {
    expect(styleFor('rock')).toBe('rock');
    expect(styleFor('singer-songwriter')).toBe('folk');
    expect(styleFor('pop')).toBe('pop');
  });

  it('plays the chord root in the bass and the chord on the piano', () => {
    const band = arrangeSection(section('verse', ['C', 'Am', 'F', 'G']), meta());
    const bassRoots = [0, 1, 2, 3].map((bar) => band.bass.find((n) => n.tick === bar * BAR)!.pitch % 12);
    expect(bassRoots).toEqual([0, 9, 5, 7]);
    const firstChord = band.piano.filter((n) => n.tick === 0).map((n) => n.pitch % 12).sort((a, b) => a - b);
    expect(firstChord).toEqual([0, 4, 7]);
    expect(band.bass.every((n) => n.pitch >= 36 && n.pitch < 55)).toBe(true);
  });

  it('puts the kick on 1 and 3 and the snare on 2 and 4 in 4/4', () => {
    const band = arrangeSection(section('chorus', ['C']), meta());
    const at = (sound: number) => band.drums.filter((n) => n.pitch === sound).map((n) => n.tick / TICKS_PER_BEAT);
    expect(at(DRUM.kick)).toEqual([0, 2]);
    expect(at(DRUM.snare)).toEqual([1, 3]);
    expect(at(DRUM.hat)).toHaveLength(8);
    expect(at(DRUM.crash)).toEqual([0]);
  });

  it('follows the dotted beat in 6/8', () => {
    const bar = (TICKS_PER_BEAT / 2) * 6;
    const band = arrangeSection(section('chorus', ['G'], 1, bar), meta({ timeSignature: [6, 8] }));
    const eighth = TICKS_PER_BEAT / 2;
    expect(band.drums.filter((n) => n.pitch === DRUM.kick).map((n) => n.tick / eighth)).toEqual([0]);
    expect(band.drums.filter((n) => n.pitch === DRUM.snare).map((n) => n.tick / eighth)).toEqual([3]);
  });

  it('starts a new piano and bass note where a chord changes in the middle of a bar', () => {
    const s = { ...section('verse', ['C']), chords: [{ tick: 0, dur: BAR * 0.75, symbol: 'C' }, { tick: BAR * 0.75, dur: BAR / 4, symbol: 'G' }] };
    const band = arrangeSection(s, meta());
    expect(band.bass.some((n) => n.tick === BAR * 0.75 && n.pitch % 12 === 7)).toBe(true);
    expect(band.bass.every((n) => n.tick + n.dur <= BAR)).toBe(true);
    expect(band.piano.filter((n) => n.tick < BAR * 0.75).every((n) => n.tick + n.dur <= BAR * 0.75)).toBe(true);
  });

  it('is lighter in a folk verse: no drums or pad', () => {
    const band = arrangeSection(section('verse', ['C', 'G']), meta({ genre: 'folk' }));
    expect(band.drums).toHaveLength(0);
    expect(band.pad).toHaveLength(0);
    expect(band.piano.length).toBe(16); // one picked note per eighth
  });

  it('plays nothing in bars without chords', () => {
    const band = arrangeSection({ ...section('verse', ['C']), bars: 2 }, meta());
    expect([...band.drums, ...band.bass, ...band.piano].every((n) => n.tick < BAR)).toBe(true);
  });

  it('lays out the whole song in its song order', () => {
    const song = createSong('Test');
    const v = { ...section('verse', ['C', 'G']), melody: [{ tick: 0, dur: 480, pitch: 64 }] };
    const c = section('chorus', ['F']);
    const s = { ...song, meta: meta(), sections: [v, c], form: [v.id, c.id, v.id] };
    const { parts, length } = arrangeSong(s);
    expect(length).toBe(6 * BAR); // 5 bars plus a held final chord
    expect(parts.bass.find((n) => n.tick === 5 * BAR)?.pitch).toBe(43); // the last chord, G
    expect(parts.drums.some((n) => n.tick === 5 * BAR && n.pitch === DRUM.crash)).toBe(true);
    expect(parts.melody.map((n) => n.tick)).toEqual([0, 3 * BAR]);
    expect(parts.bass.some((n) => n.tick === 2 * BAR && n.pitch % 12 === 5)).toBe(true);
  });
});

describe('band in the MIDI export', () => {
  it('adds piano, bass, drums and pad tracks after the melody and chords', async () => {
    const { Midi } = await import('@tonejs/midi');
    const { songToMidi } = await import('./midi');
    const song = createSong('Test');
    const v = section('chorus', ['C', 'G']);
    const midi = new Midi(songToMidi({ ...song, meta: meta(), sections: [v], form: [v.id] }));
    expect(midi.tracks.map((t) => t.name)).toEqual(['Melody', 'Chords', 'Band: piano', 'Band: bass', 'Band: drums', 'Band: pad']);
    const drums = midi.tracks[4];
    expect(drums.channel).toBe(9);
    expect(drums.notes.some((n) => n.midi === 36)).toBe(true);
  });
});
