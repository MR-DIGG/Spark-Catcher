import { describe, expect, it } from 'vitest';
import { createSong } from './model';
import {
  addSection,
  appendToForm,
  moveInForm,
  removeFromForm,
  removeSection,
  totalBars,
  updateSection,
} from './edit';

describe('song editing', () => {
  it('adds a section at the end of the song order with a numbered name', () => {
    const song = addSection(createSong(), 'verse');
    const added = song.sections.at(-1)!;
    expect(added.name).toBe('Verse 2');
    expect(song.form.at(-1)).toBe(added.id);
  });

  it('repeats a section in the song order without copying it', () => {
    const song = createSong();
    const chorus = song.sections[1];
    const next = appendToForm(song, chorus.id);
    expect(next.sections).toHaveLength(2);
    expect(next.form).toEqual([song.sections[0].id, chorus.id, chorus.id]);
  });

  it('removing a section also removes it from the song order', () => {
    const song = createSong();
    const chorus = song.sections[1];
    const next = removeSection(appendToForm(song, chorus.id), chorus.id);
    expect(next.form).toEqual([song.sections[0].id]);
  });

  it('moves and removes entries in the song order', () => {
    const song = createSong();
    const [v, c] = song.form;
    expect(moveInForm(song, 0, 1).form).toEqual([c, v]);
    expect(moveInForm(song, 0, -1).form).toEqual([v, c]);
    expect(removeFromForm(song, 0).form).toEqual([c]);
  });

  it('counts bars following the song order', () => {
    let song = createSong();
    song = updateSection(song, song.sections[0].id, { bars: 16 });
    song = appendToForm(song, song.sections[1].id);
    expect(totalBars(song)).toBe(16 + 8 + 8);
  });

  it('never changes the song it was given', () => {
    const song = createSong();
    const before = JSON.stringify(song);
    addSection(song, 'bridge');
    moveInForm(song, 0, 1);
    removeSection(song, song.sections[0].id);
    expect(JSON.stringify(song)).toBe(before);
  });
});
