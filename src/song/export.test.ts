import { describe, expect, it } from 'vitest';
import { createSong, TICKS_PER_BEAT, type Song } from './model';
import { keyFifths, layoutSong, songToMusicXml, splitDuration } from './musicxml';
import { songToChordPro } from './chordpro';

const Q = TICKS_PER_BEAT;
const BAR = 4 * Q;

function twinkle(): Song {
  const song = createSong('Twinkle & Co', new Date('2026-01-01'));
  song.meta.key = 'C major';
  song.meta.tempo = 96;
  const [verse, chorus] = song.sections;
  verse.bars = 2;
  verse.name = 'Verse 1';
  const words = ['Twin-', 'kle', 'twin-', 'kle', 'lit-', 'tle', 'star'];
  verse.melody = [60, 60, 67, 67, 69, 69, 67].map((pitch, i) => ({
    tick: i * Q,
    dur: i === 6 ? 2 * Q : Q,
    pitch,
    syllable: words[i],
  }));
  verse.chords = [
    { tick: 0, dur: BAR, symbol: 'C' },
    { tick: BAR, dur: Q * 2, symbol: 'F' },
    { tick: BAR + 2 * Q, dur: Q * 2, symbol: 'C' },
  ];
  chorus.bars = 2;
  // A note held across the barline, and an empty second bar of chords only.
  chorus.melody = [{ tick: 3 * Q, dur: 3 * Q, pitch: 70 }];
  chorus.chords = [
    { tick: 0, dur: BAR, symbol: 'Bb' },
    { tick: BAR, dur: BAR, symbol: 'G7' },
  ];
  song.form = [verse.id, chorus.id, verse.id];
  return song;
}

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror').length).toBe(0);
  return doc;
}

describe('splitDuration', () => {
  it('writes lengths as notes that exist, with dots', () => {
    expect(splitDuration(720).map((d) => `${d.type}${'.'.repeat(d.dots)}`)).toEqual(['quarter.']);
    expect(splitDuration(1200).map((d) => d.ticks)).toEqual([960, 240]);
    expect(splitDuration(1920).map((d) => d.type)).toEqual(['whole']);
  });
});

describe('keyFifths', () => {
  it('gives the sharps or flats of a key signature', () => {
    expect(keyFifths('C major')).toBe(0);
    expect(keyFifths('A major')).toBe(3);
    expect(keyFifths('Eb major')).toBe(-3);
    expect(keyFifths('F# major')).toBe(6);
    expect(keyFifths('E minor')).toBe(1);
    expect(keyFifths('D minor')).toBe(-1);
    expect(keyFifths('')).toBe(0);
  });
});

describe('layoutSong', () => {
  it('follows the song order and cuts notes at barlines', () => {
    const bars = layoutSong(twinkle());
    expect(bars.length).toBe(6);
    expect(bars.map((b) => b.label)).toEqual(['Verse 1', null, 'Chorus', null, 'Verse 1', null]);
    expect(bars[2].notes[0]).toMatchObject({ tick: 3 * Q, dur: Q, toNext: true });
    expect(bars[3].notes[0]).toMatchObject({ tick: 0, dur: 2 * Q, fromPrevious: true });
  });
});

describe('songToMusicXml', () => {
  const doc = parse(songToMusicXml(twinkle()));

  it('is a lead sheet with title, key, time, tempo and one measure per bar', () => {
    expect(doc.querySelector('work-title')?.textContent).toBe('Twinkle & Co');
    expect(doc.querySelector('fifths')?.textContent).toBe('0');
    expect(doc.querySelector('beats')?.textContent).toBe('4');
    expect(doc.querySelector('per-minute')?.textContent).toBe('96');
    expect(doc.querySelectorAll('measure').length).toBe(6);
    expect([...doc.querySelectorAll('rehearsal')].map((r) => r.textContent)).toEqual(['Verse 1', 'Chorus', 'Verse 1']);
  });

  it('fills every measure exactly', () => {
    for (const m of doc.querySelectorAll('measure')) {
      const total = [...m.querySelectorAll('note > duration')].reduce((s, d) => s + Number(d.textContent), 0);
      expect(total).toBe(BAR);
    }
  });

  it('has chord symbols, lyrics and ties', () => {
    const m2 = doc.querySelectorAll('measure')[1];
    expect([...m2.querySelectorAll('harmony root-step')].map((r) => r.textContent)).toEqual(['F', 'C']);
    const bb = doc.querySelectorAll('measure')[2].querySelector('harmony')!;
    expect(bb.querySelector('root-step')?.textContent).toBe('B');
    expect(bb.querySelector('root-alter')?.textContent).toBe('-1');
    expect(doc.querySelectorAll('measure')[3].querySelector('kind')?.textContent).toBe('dominant');
    expect([...doc.querySelectorAll('lyric text')].slice(0, 3).map((t) => t.textContent)).toEqual(['Twin', 'kle', 'twin']);
    expect([...doc.querySelectorAll('lyric syllabic')].slice(0, 7).map((t) => t.textContent)).toEqual([
      'begin', 'end', 'begin', 'end', 'begin', 'end', 'single',
    ]);
    expect(doc.querySelectorAll('measure')[2].querySelector('tie[type="start"]')).not.toBeNull();
    expect(doc.querySelectorAll('measure')[3].querySelector('tie[type="stop"]')).not.toBeNull();
    expect(doc.querySelector('measure:last-child bar-style')?.textContent).toBe('light-heavy');
  });

  it('writes a playable empty file for a song with no sections', () => {
    const song = createSong();
    song.form = [];
    expect(parse(songToMusicXml(song)).querySelectorAll('measure').length).toBe(1);
  });
});

describe('songToChordPro', () => {
  it('writes lyrics with chords where they change, and chord charts without lyrics', () => {
    const text = songToChordPro(twinkle());
    expect(text).toContain('{title: Twinkle & Co}');
    expect(text).toContain('{key: C}');
    expect(text).toContain('{start_of_verse: Verse 1}\n[C]Twinkle twinkle [F]little [C]star\n{end_of_verse}');
    expect(text).toContain('{start_of_chorus: Chorus}\n| [Bb] | [G7] |\n{end_of_chorus}');
  });
});
