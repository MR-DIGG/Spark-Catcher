import { describe, expect, it } from 'vitest';
import { createSong, TICKS_PER_BEAT } from './model';
import { applyFormTemplate, FORM_TEMPLATES, invertInScale, shiftInScale, suggestSection } from './form';
import { isInScale, parseKey } from '../music/theory';
import { addSection } from './edit';

const Q = TICKS_PER_BEAT;
const C = parseKey('C major')!;
const notes = (pitches: number[]) => pitches.map((pitch, i) => ({ tick: i * Q, dur: Q, pitch }));

describe('scale moves', () => {
  it('moves a melody along the scale and turns it upside down', () => {
    expect(shiftInScale(notes([60, 64, 67]), 1, C).map((n) => n.pitch)).toEqual([62, 65, 69]);
    expect(shiftInScale(notes([60]), -1, C).map((n) => n.pitch)).toEqual([59]);
    expect(invertInScale(notes([60, 62, 64]), C).map((n) => n.pitch)).toEqual([60, 59, 57]);
    // A note outside the key keeps its semitone offset.
    expect(shiftInScale(notes([61]), 1, C).map((n) => n.pitch)).toEqual([63]);
  });
});

describe('applyFormTemplate', () => {
  it('builds the song order, with a new verse that shares the tune and a repeated chorus', () => {
    const song = createSong();
    song.sections[0].melody = notes([60, 62]).map((n) => ({ ...n, syllable: 'la' }));
    const result = applyFormTemplate(song, FORM_TEMPLATES[0]);
    const name = (id: string) => result.sections.find((s) => s.id === id)!.name;
    expect(result.form.map(name)).toEqual(['Verse', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Chorus']);
    const verse2 = result.sections.find((s) => s.name === 'Verse 2')!;
    expect(verse2.melody.map((n) => n.pitch)).toEqual([60, 62]);
    expect(verse2.melody[0].syllable).toBeUndefined();
    expect(result.sections.find((s) => s.name === 'Bridge')!.melody).toEqual([]);
    // The original sections are untouched.
    expect(result.sections[0]).toBe(song.sections[0]);
  });
});

describe('suggestSection', () => {
  it('makes a bridge from the chorus: in key, inside the section, with a chord per bar', () => {
    let song = createSong();
    song.meta.key = 'C major';
    song.sections[1].melody = notes([64, 64, 65, 67, 67, 65, 64, 62]);
    song = addSection(song, 'bridge');
    const bridge = song.sections[2];
    const s = suggestSection(song, bridge.id, 1)!;
    expect(s.melody.length).toBeGreaterThan(0);
    for (const n of s.melody) {
      expect(isInScale(n.pitch, C)).toBe(true);
      expect(n.tick + n.dur).toBeLessThanOrEqual(bridge.bars * 4 * Q);
    }
    expect(s.chords.length).toBe(bridge.bars);
    expect(s.chords[0].symbol).not.toBe('C');
    expect(s.description).toContain('Chorus');
  });

  it('gives different ideas for different seeds, and chords alone when there is no melody', () => {
    let song = createSong();
    song.meta.key = 'G major';
    song.sections[0].melody = notes([67, 69, 71, 72, 74, 72, 71, 69]);
    song = addSection(song, 'bridge');
    const id = song.sections[2].id;
    const ideas = new Set([1, 2, 3, 4, 5, 6].map((seed) => JSON.stringify(suggestSection(song, id, seed)!.melody)));
    expect(ideas.size).toBeGreaterThan(1);
    const empty = createSong();
    const s = suggestSection(empty, empty.sections[1].id)!;
    expect(s.melody).toEqual([]);
    expect(s.chords.length).toBe(8);
  });
});
