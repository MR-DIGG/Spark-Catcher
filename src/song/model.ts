/**
 * The song project format.
 *
 * One Song object is the single source of truth for a song. Lead sheets,
 * MIDI and every other export are generated from it later.
 *
 * Time is measured in ticks, not seconds, so changing the tempo never moves
 * a note. TICKS_PER_BEAT ticks make one beat (a quarter note in 4/4).
 */

export const SCHEMA_VERSION = 1;
export const TICKS_PER_BEAT = 480;

export const SECTION_TYPES = [
  'intro',
  'verse',
  'prechorus',
  'chorus',
  'bridge',
  'outro',
  'other',
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export interface Note {
  /** Start time in ticks from the start of the section. */
  tick: number;
  /** Length in ticks. */
  dur: number;
  /** MIDI pitch number: 60 is middle C. */
  pitch: number;
  /** The lyric syllable sung on this note, if any. */
  syllable?: string;
  /** Set on notes the app heard in a recording but is not sure about, so they can be checked. */
  unsure?: boolean;
}

export interface Chord {
  tick: number;
  dur: number;
  /** A chord symbol such as "C", "Am" or "G7". */
  symbol: string;
}

export interface Section {
  id: string;
  type: SectionType;
  /** Display name, for example "Verse 1". */
  name: string;
  bars: number;
  /** Locked sections are never changed by suggestions. */
  locked: boolean;
  melody: Note[];
  chords: Chord[];
  lyrics: string[];
}

export interface SongMeta {
  tempo: number;
  timeSignature: [number, number];
  /** A key such as "C major" or "A minor"; empty until chosen. */
  key: string;
  genre: string;
  /**
   * The octave chords are played in (3 puts their root from C3 up, below
   * middle C). Only changes how chords sound, never the notes or chords.
   */
  chordOctave?: number;
}

/** The octave chords sound in when none is chosen. */
export const DEFAULT_CHORD_OCTAVE = 3;

/** The lowest MIDI pitch of a chord's root in the song's chord octave. */
export function chordLow(meta: Pick<SongMeta, 'chordOctave'>): number {
  return 12 * ((meta.chordOctave ?? DEFAULT_CHORD_OCTAVE) + 1);
}

export interface Song {
  schemaVersion: number;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  meta: SongMeta;
  sections: Section[];
  /** The order the song is played in, as a list of section ids. Ids may repeat. */
  form: string[];
}

export const DEFAULT_META: SongMeta = {
  tempo: 100,
  timeSignature: [4, 4],
  key: '',
  genre: 'pop',
};

export function newId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${random}`;
}

export function createSection(type: SectionType, name?: string): Section {
  return {
    id: newId('sec'),
    type,
    name: name ?? type.charAt(0).toUpperCase() + type.slice(1),
    bars: 8,
    locked: false,
    melody: [],
    chords: [],
    lyrics: [],
  };
}

/** A new, empty song with one verse and one chorus to start from. */
export function createSong(title = 'Untitled song', now = new Date()): Song {
  const verse = createSection('verse');
  const chorus = createSection('chorus');
  const stamp = now.toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('song'),
    title,
    createdAt: stamp,
    updatedAt: stamp,
    meta: { ...DEFAULT_META, timeSignature: [...DEFAULT_META.timeSignature] },
    sections: [verse, chorus],
    form: [verse.id, chorus.id],
  };
}

export class SongFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SongFormatError';
  }
}

// ---- Validation -----------------------------------------------------------
// Files can come from anywhere (an older version, a hand edit, a different
// app), so everything read from outside is checked before it is used.

type Obj = Record<string, unknown>;

function fail(path: string, expected: string): never {
  throw new SongFormatError(`Invalid song file: "${path}" should be ${expected}.`);
}

function obj(v: unknown, path: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'an object');
  return v as Obj;
}
function str(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, 'text');
  return v;
}
function num(v: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    fail(path, `a number from ${min} to ${max}`);
  }
  return v;
}
function int(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    fail(path, `a whole number from ${min} to ${max}`);
  }
  return v;
}
function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'true or false');
  return v;
}
function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'a list');
  return v;
}

function parseNote(v: unknown, path: string): Note {
  const o = obj(v, path);
  const note: Note = {
    tick: int(o.tick, `${path}.tick`, 0, Number.MAX_SAFE_INTEGER),
    dur: int(o.dur, `${path}.dur`, 1, Number.MAX_SAFE_INTEGER),
    pitch: int(o.pitch, `${path}.pitch`, 0, 127),
  };
  if (o.syllable !== undefined) note.syllable = str(o.syllable, `${path}.syllable`);
  if (o.unsure !== undefined && bool(o.unsure, `${path}.unsure`)) note.unsure = true;
  return note;
}

function parseChord(v: unknown, path: string): Chord {
  const o = obj(v, path);
  return {
    tick: int(o.tick, `${path}.tick`, 0, Number.MAX_SAFE_INTEGER),
    dur: int(o.dur, `${path}.dur`, 1, Number.MAX_SAFE_INTEGER),
    symbol: str(o.symbol, `${path}.symbol`),
  };
}

function parseSection(v: unknown, path: string): Section {
  const o = obj(v, path);
  const type = str(o.type, `${path}.type`);
  if (!(SECTION_TYPES as readonly string[]).includes(type)) {
    fail(`${path}.type`, `one of ${SECTION_TYPES.join(', ')}`);
  }
  return {
    id: str(o.id, `${path}.id`),
    type: type as SectionType,
    name: str(o.name, `${path}.name`),
    bars: int(o.bars, `${path}.bars`, 1, 256),
    locked: bool(o.locked, `${path}.locked`),
    melody: arr(o.melody, `${path}.melody`).map((n, i) => parseNote(n, `${path}.melody[${i}]`)),
    chords: arr(o.chords, `${path}.chords`).map((c, i) => parseChord(c, `${path}.chords[${i}]`)),
    lyrics: arr(o.lyrics, `${path}.lyrics`).map((l, i) => str(l, `${path}.lyrics[${i}]`)),
  };
}

/** Checks unknown data (for example a loaded file) and returns a valid Song. */
export function parseSong(data: unknown): Song {
  const o = obj(data, 'song');
  const version = int(o.schemaVersion, 'schemaVersion', 1, Number.MAX_SAFE_INTEGER);
  if (version > SCHEMA_VERSION) {
    throw new SongFormatError(
      `This song was saved by a newer version of Spark Catcher (format ${version}). Please update the app.`,
    );
  }
  const m = obj(o.meta, 'meta');
  const ts = arr(m.timeSignature, 'meta.timeSignature');
  if (ts.length !== 2) fail('meta.timeSignature', 'two numbers, like [4, 4]');
  const sections = arr(o.sections, 'sections').map((s, i) => parseSection(s, `sections[${i}]`));
  const ids = new Set(sections.map((s) => s.id));
  if (ids.size !== sections.length) fail('sections', 'a list with no repeated ids');
  const form = arr(o.form, 'form').map((id, i) => {
    const s = str(id, `form[${i}]`);
    if (!ids.has(s)) fail(`form[${i}]`, 'the id of one of the sections');
    return s;
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    id: str(o.id, 'id'),
    title: str(o.title, 'title'),
    createdAt: str(o.createdAt, 'createdAt'),
    updatedAt: str(o.updatedAt, 'updatedAt'),
    meta: {
      tempo: num(m.tempo, 'meta.tempo', 20, 400),
      timeSignature: [
        int(ts[0], 'meta.timeSignature[0]', 1, 32),
        int(ts[1], 'meta.timeSignature[1]', 1, 32),
      ],
      key: str(m.key, 'meta.key'),
      genre: str(m.genre, 'meta.genre'),
      ...(m.chordOctave !== undefined ? { chordOctave: int(m.chordOctave, 'meta.chordOctave', 1, 6) } : {}),
    },
    sections,
    form,
  };
}
