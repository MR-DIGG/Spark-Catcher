/**
 * Small, pure editing operations on a song. Each returns a new Song and never
 * changes the one passed in, which keeps undo and saving simple later on.
 */
import { createSection, type Section, type SectionType, type Song } from './model';

export function renameSong(song: Song, title: string): Song {
  return { ...song, title };
}

export function updateMeta(song: Song, meta: Partial<Song['meta']>): Song {
  return { ...song, meta: { ...song.meta, ...meta } };
}

/** Adds a new section and plays it at the end of the song. */
export function addSection(song: Song, type: SectionType): Song {
  const count = song.sections.filter((s) => s.type === type).length;
  const base = type.charAt(0).toUpperCase() + type.slice(1);
  const section = createSection(type, count === 0 ? base : `${base} ${count + 1}`);
  return { ...song, sections: [...song.sections, section], form: [...song.form, section.id] };
}

export function updateSection(song: Song, id: string, changes: Partial<Omit<Section, 'id'>>): Song {
  return {
    ...song,
    sections: song.sections.map((s) => (s.id === id ? { ...s, ...changes } : s)),
  };
}

/** Removes a section and every place it appears in the song order. */
export function removeSection(song: Song, id: string): Song {
  return {
    ...song,
    sections: song.sections.filter((s) => s.id !== id),
    form: song.form.filter((f) => f !== id),
  };
}

/** Plays an existing section again at the end (for example a repeated chorus). */
export function appendToForm(song: Song, id: string): Song {
  if (!song.sections.some((s) => s.id === id)) return song;
  return { ...song, form: [...song.form, id] };
}

export function removeFromForm(song: Song, index: number): Song {
  return { ...song, form: song.form.filter((_, i) => i !== index) };
}

/** Moves one entry of the song order up (-1) or down (+1). */
export function moveInForm(song: Song, index: number, delta: -1 | 1): Song {
  const target = index + delta;
  if (index < 0 || index >= song.form.length || target < 0 || target >= song.form.length) {
    return song;
  }
  const form = [...song.form];
  [form[index], form[target]] = [form[target], form[index]];
  return { ...song, form };
}

/** Total length of the song in bars, following the song order. */
export function totalBars(song: Song): number {
  const bars = new Map(song.sections.map((s) => [s.id, s.bars]));
  return song.form.reduce((sum, id) => sum + (bars.get(id) ?? 0), 0);
}
