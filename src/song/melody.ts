/**
 * Editing a section's melody. All functions are pure: they return a new list
 * of notes and never change the one passed in.
 *
 * Notes are identified by their position in the (sorted) list, which is how
 * the piano roll refers to them.
 */
import { TICKS_PER_BEAT, type Note, type Section, type SongMeta } from './model';

export const LOWEST_PITCH = 36; // C2
export const HIGHEST_PITCH = 96; // C7

/** Grid sizes the user can snap to, in ticks. */
export const GRID_OPTIONS = [
  { label: 'Quarter notes', ticks: TICKS_PER_BEAT },
  { label: 'Eighth notes', ticks: TICKS_PER_BEAT / 2 },
  { label: 'Sixteenth notes', ticks: TICKS_PER_BEAT / 4 },
] as const;

/** Length of one bar in ticks for a time signature such as [4, 4] or [6, 8]. */
export function ticksPerBar(meta: Pick<SongMeta, 'timeSignature'>): number {
  const [beats, unit] = meta.timeSignature;
  return Math.round(beats * TICKS_PER_BEAT * (4 / unit));
}

export function sectionLength(section: Pick<Section, 'bars'>, meta: Pick<SongMeta, 'timeSignature'>): number {
  return section.bars * ticksPerBar(meta);
}

/** Rounds a tick down to the grid. */
export function snapDown(tick: number, grid: number): number {
  return Math.floor(tick / grid) * grid;
}

/** Rounds a tick to the nearest grid line. */
export function snapNearest(tick: number, grid: number): number {
  return Math.round(tick / grid) * grid;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
}

/** Keeps a note inside the section and the pitch range, and at least `minDur` long. */
export function fitNote(note: Note, length: number, minDur: number): Note {
  const dur = clamp(note.dur, minDur, length);
  return {
    ...note,
    pitch: clamp(Math.round(note.pitch), LOWEST_PITCH, HIGHEST_PITCH),
    tick: clamp(note.tick, 0, length - dur),
    dur,
  };
}

/** Adds a note, replacing any note that starts at the same time and pitch. */
export function addNote(notes: Note[], note: Note): { notes: Note[]; index: number } {
  const others = notes.filter((n) => !(n.tick === note.tick && n.pitch === note.pitch));
  const sorted = sortNotes([...others, note]);
  return { notes: sorted, index: sorted.indexOf(note) };
}

export function replaceNote(notes: Note[], index: number, note: Note): { notes: Note[]; index: number } {
  if (index < 0 || index >= notes.length) return { notes, index: -1 };
  return addNote(
    notes.filter((_, i) => i !== index),
    note,
  );
}

export function deleteNote(notes: Note[], index: number): Note[] {
  return notes.filter((_, i) => i !== index);
}

/** Moves a note by a number of ticks and semitones. */
export function moveNote(note: Note, dTicks: number, dPitch: number): Note {
  return { ...note, tick: note.tick + dTicks, pitch: note.pitch + dPitch };
}

/** Removes notes (or chords) that no longer fit, for example after a section is shortened. */
export function trimToLength<T extends { tick: number; dur: number }>(notes: T[], length: number): T[] {
  return notes
    .filter((n) => n.tick < length)
    .map((n) => (n.tick + n.dur > length ? { ...n, dur: length - n.tick } : n));
}
