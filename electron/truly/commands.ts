/**
 * The commands Truly can run on Ian's songs. Each one does one job, works
 * on the song files through the SongStore, and answers in plain words.
 *
 * Safety rules every command follows:
 * - Settings (tempo, time signature, key name, genre) never move notes.
 * - A locked part is never changed; Truly can unlock it with edit_part.
 * - Every change keeps the version before it, so undo_change can put it back.
 * - Deleting moves songs to the Trash; exports never overwrite a file.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  createSong,
  newId,
  SECTION_TYPES,
  TICKS_PER_BEAT,
  type Note,
  type Section,
  type SectionType,
  type Song,
} from '../../src/song/model';
import { addSection, removeSection, renameSong, totalBars, updateMeta, updateSection } from '../../src/song/edit';
import { applyFormTemplate, FORM_TEMPLATES, suggestSection } from '../../src/song/form';
import { sortNotes, ticksPerBar } from '../../src/song/melody';
import { songToMusicXml } from '../../src/song/musicxml';
import { songToChordPro } from '../../src/song/chordpro';
import { songToMidi } from '../../src/song/midi';
import { fileBaseFor, songToFileText } from '../../src/song/file';
import { readSongsFile } from '../../src/song/backup';
import { guessKey, suggestChords } from '../../src/music/harmony';
import { parseChord } from '../../src/music/chords';
import { parseKey, pitchName, type Key } from '../../src/music/theory';
import { KEYS } from '../../src/song/keys';
import { splitLyrics } from '../../src/lyrics/syllables';
import { placeSyllables } from '../../src/lyrics/place';
import { trackPitch } from '../../src/audio/pitch';
import { segmentNotes, transcribe } from '../../src/song/transcribe';
import { detectBeat, startBeforeFirstNote } from '../../src/song/tempo';
import { onsetsOf } from '../../src/song/takes';
import type { StoredRecording } from '../../src/song/storage';
import { SongStore, StoreError } from '../store';
import { COMMANDS, type CommandSpec } from './spec';
import {
  barsWithChords,
  beatTicks,
  formatChords,
  formatNotes,
  overlaps,
  parseChords,
  parseNotes,
  parsePitch,
  position,
  replaceChordsInBars,
  TextError,
} from './text';

export type Reply = { ok: true; summary: string; output: string } | { ok: false; error: string };

export interface Context {
  store: SongStore;
  now?: () => Date;
  /** Saves unsaved studio edits before a song is changed. */
  beforeChange?: (songId: string) => Promise<void>;
  /** Tells the studio window a song changed (or was added or removed). */
  changed?: (songIds: string[]) => void;
  /** Shows the studio window on a song. Returns false if there is no window. */
  openInStudio?: (songId: string, workspace: string | null) => Promise<boolean>;
  /** Turns an audio file into mono samples. */
  decodeAudio?: (bytes: ArrayBuffer) => Promise<{ samples: Float32Array; sampleRate: number }>;
  /** Sends Truly a notice. */
  notify?: (name: string, message: string) => void;
  /** Runs slow work after the reply is sent (voice memos). */
  background?: (job: () => Promise<void>) => void;
}

/** A problem to tell Ian about, in plain words. */
export class UserError extends Error {}

type Args = Record<string, unknown>;
type Handler = (ctx: Context, a: ArgReader) => Promise<{ summary: string; output: string }>;

// ---- arguments ---------------------------------------------------------------

class ArgReader {
  constructor(
    private readonly spec: CommandSpec,
    private readonly args: Args,
  ) {}

  private raw(name: string): unknown {
    const v = this.args[name];
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
      if (this.spec.args[name]?.required) throw new UserError(`I need "${name}": ${this.spec.args[name].help}.`);
      return undefined;
    }
    return v;
  }
  text(name: string): string | undefined {
    const v = this.raw(name);
    if (v === undefined) return undefined;
    if (typeof v !== 'string' && typeof v !== 'number') throw new UserError(`"${name}" should be text.`);
    return String(v).trim();
  }
  need(name: string): string {
    const v = this.text(name);
    if (v === undefined) throw new UserError(`I need "${name}": ${this.spec.args[name]?.help ?? ''}.`);
    return v;
  }
  number(name: string): number | undefined {
    const v = this.raw(name);
    if (v === undefined) return undefined;
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    if (!Number.isFinite(n)) throw new UserError(`"${name}" should be a number.`);
    return n;
  }
  whole(name: string, min: number, max: number): number | undefined {
    const n = this.number(name);
    if (n === undefined) return undefined;
    if (!Number.isInteger(n) || n < min || n > max) throw new UserError(`"${name}" should be a whole number from ${min} to ${max}.`);
    return n;
  }
  yesNo(name: string): boolean | undefined {
    const v = this.raw(name);
    if (v === undefined) return undefined;
    if (typeof v === 'boolean') return v;
    const s = String(v).trim().toLowerCase();
    if (['yes', 'true', 'y', '1'].includes(s)) return true;
    if (['no', 'false', 'n', '0'].includes(s)) return false;
    throw new UserError(`"${name}" should be yes or no.`);
  }
}

// ---- finding songs and parts --------------------------------------------------

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

async function findSongId(ctx: Context, name: string): Promise<string> {
  const songs = await ctx.store.list();
  const exact = songs.find((s) => s.id === name.trim());
  if (exact) return exact.id;
  const byTitle = songs.filter((s) => norm(s.title) === norm(name));
  const matches = byTitle.length ? byTitle : songs.filter((s) => norm(s.title).includes(norm(name)));
  if (matches.length === 1) return matches[0].id;
  if (matches.length > 1) {
    throw new UserError(
      `More than one song matches "${name}": ${matches.map((s) => `"${s.title}" (id ${s.id}, changed ${when(s.updatedAt)})`).join('; ')}. Nothing was changed. Ask Ian which one, and use its id.`,
    );
  }
  const some = songs
    .slice(0, 10)
    .map((s) => `"${s.title}"`)
    .join(', ');
  throw new UserError(`There's no song called "${name}".${songs.length ? ` Recent songs: ${some}.` : ' There are no songs yet.'}`);
}

async function loadSong(ctx: Context, id: string): Promise<Song> {
  const song = await ctx.store.load(id);
  if (!song) throw new UserError('That song could not be found any more.');
  return song;
}

function findPart(song: Song, name: string): Section {
  const n = norm(name);
  const exact = song.sections.filter((s) => norm(s.name) === n || s.id === name.trim());
  if (exact.length === 1) return exact[0];
  if (/^\d+$/.test(n)) {
    const s = song.sections[Number(n) - 1];
    if (s) return s;
  }
  const loose = song.sections.filter((s) => norm(s.name).startsWith(n) || norm(s.name).replace(/[^a-z0-9]/g, '') === n.replace(/[^a-z0-9]/g, ''));
  if (exact.length === 0 && loose.length === 1) return loose[0];
  const names = song.sections.map((s, i) => `${i + 1}. ${s.name}`).join(', ');
  if (exact.length > 1 || loose.length > 1) {
    throw new UserError(`More than one part of "${song.title}" matches "${name}". Use the part's number instead. Parts: ${names}.`);
  }
  throw new UserError(`"${song.title}" has no part called "${name}". Its parts are: ${names || 'none'}.`);
}

function unlocked(section: Section): Section {
  if (section.locked) {
    throw new UserError(`"${section.name}" is locked, so it wasn't changed. Ian can unlock it, or Truly can with edit_part (locked: no).`);
  }
  return section;
}

function partType(text: string): SectionType {
  const t = norm(text).replace(/[^a-z]/g, '');
  if ((SECTION_TYPES as readonly string[]).includes(t)) return t as SectionType;
  throw new UserError(`"${text}" isn't a part type. Use one of: intro, verse, prechorus, chorus, bridge, outro, other.`);
}

const TEMPLATE_NAMES: Record<string, string> = {
  pop: 'Pop: Verse, Chorus',
  'pop with pre-chorus': 'Pop with pre-chorus',
  'pop with prechorus': 'Pop with pre-chorus',
  rock: 'Rock:',
  folk: 'Folk:',
  classic: 'Classic (AABA)',
  aaba: 'Classic (AABA)',
};

function template(name: string) {
  const prefix = TEMPLATE_NAMES[norm(name)];
  const t = prefix && FORM_TEMPLATES.find((f) => f.name.startsWith(prefix));
  if (!t) throw new UserError(`"${name}" isn't a song shape. Use one of: pop, pop with pre-chorus, rock, folk, classic.`);
  return t;
}

/** "G", "Gm", "g minor", "Bb major" → "G major", "G minor", "Bb major". */
function keyName(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ');
  const m = /^([A-Ga-g])([#b♯♭]?)\s*(m|min|minor|maj|major)?$/i.exec(t);
  if (!m) throw new UserError(`"${text}" isn't a key. Write it like "G major" or "E minor".`);
  const acc = m[2] === '♯' ? '#' : m[2] === '♭' ? 'b' : m[2];
  const mode = m[3] && /^m(in(or)?)?$/i.test(m[3]) && m[3] !== 'M' ? 'minor' : 'major';
  const name = `${m[1].toUpperCase()}${acc} ${mode}`;
  if (!parseKey(name)) throw new UserError(`"${text}" isn't a key. Write it like "G major" or "E minor".`);
  return name;
}

function timeSignature(text: string): [number, number] {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(text);
  const top = m ? Number(m[1]) : NaN;
  const bottom = m ? Number(m[2]) : NaN;
  if (!m || top < 1 || top > 32 || ![1, 2, 4, 8, 16].includes(bottom)) {
    throw new UserError(`"${text}" isn't a time signature. Write it like "4/4", "3/4" or "6/8".`);
  }
  return [top, bottom];
}

function genre(text: string): string {
  const g = norm(text);
  if (!['pop', 'rock', 'folk'].includes(g)) throw new UserError(`"${text}" isn't a genre Spark Catcher plays. Use pop, rock or folk.`);
  return g;
}

// ---- words ---------------------------------------------------------------------

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function flatsFor(song: Song): boolean {
  return parseKey(song.meta.key)?.flats ?? false;
}

function partLine(song: Song, s: Section, i: number): string {
  const unsure = s.melody.filter((n) => n.unsure).length;
  const bits = [
    s.melody.length ? `tune ${plural(s.melody.length, 'note')}${unsure ? ` (${unsure} unsure)` : ''}` : 'no tune yet',
    s.chords.length ? `chords in ${barsWithChords(s.chords, s.bars, song.meta)} of ${s.bars} bars` : 'no chords yet',
    s.lyrics.filter((l) => l.trim()).length ? plural(s.lyrics.filter((l) => l.trim()).length, 'lyric line') : 'no words yet',
  ];
  return `${i + 1}. ${s.name} (${s.type}, ${plural(s.bars, 'bar')}${s.locked ? ', locked' : ''}): ${bits.join(', ')}`;
}

function shapeText(song: Song): string {
  const names = new Map(song.sections.map((s) => [s.id, s.name]));
  return song.form.map((id) => names.get(id) ?? '?').join(' → ') || '(empty)';
}

function lengthText(song: Song): string {
  const bars = totalBars(song);
  const beats = (bars * ticksPerBar(song.meta)) / beatTicks(song.meta);
  const seconds = Math.round((beats * 60) / song.meta.tempo);
  return `${plural(bars, 'bar')}, about ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const undoHint = (song: Song) => `To undo this, use undo_change on "${song.title}".`;

// ---- changing songs --------------------------------------------------------------

/**
 * Changes a song safely: saves the studio's unsaved edits first, loads the
 * song fresh, applies the change, keeps the version before it, saves, and
 * tells the studio window.
 */
async function change(
  ctx: Context,
  name: string,
  note: string | ((song: Song) => string),
  apply: (song: Song) => { song: Song; summary: string; output: string },
): Promise<{ summary: string; output: string }> {
  const id = await findSongId(ctx, name);
  await ctx.beforeChange?.(id);
  const before = await loadSong(ctx, id);
  const result = apply(before);
  const saved = await ctx.store.save(result.song, {
    note: `Before Truly: ${typeof note === 'string' ? note : note(before)}`,
    now: ctx.now?.(),
  });
  ctx.changed?.([saved.id]);
  return { summary: result.summary, output: `${result.output}\n${undoHint(saved)}` };
}

/** Grows a part so every note and chord fits inside it (never shrinks it). */
function fit(song: Song, section: Section, changes: Partial<Section>): Song {
  const next = { ...section, ...changes };
  const barTicks = ticksPerBar(song.meta);
  const lastEnd = Math.max(0, ...next.melody.map((n) => n.tick + n.dur), ...next.chords.map((c) => c.tick + c.dur));
  const needed = Math.ceil(lastEnd / barTicks);
  if (needed > 256) throw new UserError('That would make the part longer than 256 bars.');
  const bars = Math.max(next.bars, needed, 1);
  return updateSection(song, section.id, { ...changes, ...(bars !== section.bars ? { bars } : {}) });
}

function barRange(a: ArgReader, section: Section): [number, number] {
  const from = a.whole('from_bar', 1, 256)!;
  const to = a.whole('to_bar', 1, 256) ?? from;
  if (to < from) throw new UserError('"to_bar" should not be before "from_bar".');
  if (from > section.bars) throw new UserError(`"${section.name}" only has ${plural(section.bars, 'bar')}.`);
  return [from, to];
}

function transposeChord(symbol: string, steps: number, flats: boolean): string {
  const c = parseChord(symbol);
  if (!c) return symbol;
  const root = pitchName((((c.root + steps) % 12) + 12) % 12 + 60, flats).replace(/-?\d+$/, '');
  return root + c.suffix;
}

/** The key `steps` semitones away, spelled the way the key picker spells it. */
function transposeKey(name: string, steps: number): string | null {
  const key = parseKey(name);
  if (!key) return null;
  const tonic = (((key.tonic + steps) % 12) + 12) % 12;
  return KEYS.find((k) => {
    const p = parseKey(k);
    return p && p.tonic === tonic && p.mode === key.mode;
  }) ?? null;
}

// ---- voice memos -----------------------------------------------------------------

/** Places the notes of a recording in a part, finding the beat from the singing. */
export function notesFromRecording(samples: Float32Array, sampleRate: number, meta: Song['meta']) {
  const frames = trackPitch(samples, sampleRate);
  const { notes: heard } = segmentNotes(frames);
  const beat = detectBeat(onsetsOf(heard));
  const tempo = beat ? Math.round(beat.bpm) : meta.tempo;
  const barTicks = ticksPerBar(meta);
  const beatSeconds = 60 / tempo;
  const startAt = startBeforeFirstNote(
    beat?.firstBeat ?? heard[0]?.start ?? 0,
    heard[0]?.start,
    (barTicks / TICKS_PER_BEAT) * beatSeconds,
    beatSeconds / 8,
  );
  const result = transcribe(frames, { tempo, startAt, grid: TICKS_PER_BEAT / 4, length: 256 * barTicks });
  const lastEnd = Math.max(0, ...result.notes.map((n) => n.tick + n.dur));
  const bars = Math.min(256, Math.max(1, Math.ceil(lastEnd / barTicks)));
  return { notes: result.notes, tempo, startAt, bars, detected: beat !== null };
}

async function readVoiceMemo(ctx: Context, song: Song, file: string): Promise<void> {
  const title = song.title;
  try {
    if (!ctx.decodeAudio) throw new UserError('the studio part of the app that reads audio is not running');
    const bytes = await fs.readFile(file);
    const rec = await ctx.decodeAudio(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const current = (await ctx.store.load(song.id)) ?? song;
    const part = current.sections[0];
    if (!part) throw new UserError('the song has no parts');
    const placed = notesFromRecording(rec.samples, rec.sampleRate, current.meta);
    const recording: StoredRecording = {
      songId: current.id,
      sectionId: part.id,
      samples: rec.samples,
      sampleRate: rec.sampleRate,
      startAt: placed.startAt,
    };
    await ctx.store.saveRecording(recording);
    if (part.melody.length || part.locked) {
      ctx.notify?.('tune_ready', `The voice memo is kept with "${title}", but ${part.name} already had notes, so none were placed.`);
      return;
    }
    await ctx.beforeChange?.(current.id);
    const fresh = (await ctx.store.load(current.id)) ?? current;
    let next = updateSection(fresh, part.id, { melody: placed.notes, bars: Math.max(part.bars, placed.bars) });
    if (!fresh.meta.tempo || fresh.meta.tempo === 100) next = updateMeta(next, { tempo: placed.tempo });
    await ctx.store.save(next, { note: 'Before Truly: placed notes from the voice memo', now: ctx.now?.() });
    ctx.changed?.([current.id]);
    const unsure = placed.notes.filter((n) => n.unsure).length;
    ctx.notify?.(
      'tune_ready',
      placed.notes.length
        ? `Your idea "${title}" now has ${plural(placed.notes.length, 'tune note')} in ${part.name}, at about ${placed.tempo} beats per minute.${unsure ? ` ${unsure} are orange (unsure) and worth a listen.` : ''}`
        : `No notes could be heard in the voice memo for "${title}". The recording is kept with ${part.name}; try humming on "da" or "la".`,
    );
  } catch (e) {
    ctx.notify?.('tune_ready', `The voice memo for "${title}" couldn't be turned into notes: ${e instanceof Error ? e.message : String(e)}.`);
  }
}

// ---- files -----------------------------------------------------------------------

async function exportFile(ctx: Context, folderArg: string | undefined, base: string, ext: string, data: string | Uint8Array): Promise<string> {
  const folder = folderArg ? path.resolve(folderArg) : ctx.store.exportsDir;
  try {
    await fs.mkdir(folder, { recursive: true });
  } catch {
    throw new UserError(`The folder "${folder}" can't be used.`);
  }
  for (let n = 1; ; n++) {
    const file = path.join(folder, `${base}${n === 1 ? '' : ` (${n})`}${ext}`);
    try {
      await fs.writeFile(file, data, { flag: 'wx' });
      return file;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw new UserError(`The file couldn't be saved in "${folder}".`);
    }
  }
}

/** Brings songs in, giving a song that is already there a new id (as a copy). */
export async function importSongs(store: SongStore, text: string, options: { copyIfPresent: boolean }): Promise<{ added: Song[]; skipped: string[] }> {
  const backup = readSongsFile(text);
  const added: Song[] = [];
  const skipped: string[] = [];
  for (const original of backup.songs) {
    let song = original;
    if (await store.has(song.id)) {
      if (!options.copyIfPresent) {
        skipped.push(song.title);
        continue;
      }
      song = { ...song, id: newId('song'), title: `${song.title} (imported)` };
    }
    const saved = await store.save({ ...song, updatedAt: original.updatedAt });
    for (const rec of backup.recordings.filter((r) => r.songId === original.id)) await store.saveRecording({ ...rec, songId: saved.id });
    added.push(saved);
  }
  return { added, skipped };
}

// ---- the commands ------------------------------------------------------------------

const handlers: Record<string, Handler> = {
  async list_projects(ctx, a) {
    const search = a.text('search');
    const howMany = a.whole('how_many', 1, 500) ?? 20;
    let songs = await ctx.store.loadAll();
    if (search) {
      const q = norm(search);
      songs = songs.filter((s) => norm(s.title).includes(q) || s.sections.some((p) => norm(p.lyrics.join(' ')).includes(q)));
    }
    if (songs.length === 0) {
      return { summary: 'No songs found', output: search ? `No songs match "${search}".` : 'There are no songs yet.' };
    }
    const lines = songs.slice(0, howMany).map((s) => {
      const withTune = s.sections.filter((p) => p.melody.length).length;
      const withChords = s.sections.filter((p) => p.chords.length).length;
      const withWords = s.sections.filter((p) => p.lyrics.some((l) => l.trim())).length;
      return `- "${s.title}" (id ${s.id}): changed ${when(s.updatedAt)}, ${s.meta.key || 'no key yet'}, ${plural(s.sections.length, 'part')}: ${withTune} with tune, ${withChords} with chords, ${withWords} with words.`;
    });
    const more = songs.length > howMany ? `\n…and ${songs.length - howMany} more.` : '';
    return { summary: `Listed ${plural(Math.min(howMany, songs.length), 'song')}`, output: lines.join('\n') + more };
  },

  async read_project(ctx, a) {
    const song = await loadSong(ctx, await findSongId(ctx, a.need('project')));
    const recs = await ctx.store.loadRecordings(song.id);
    const recNames = song.sections.filter((s) => recs.some((r) => r.sectionId === s.id)).map((s) => s.name);
    const output = [
      `"${song.title}" (id ${song.id})`,
      `Key: ${song.meta.key || 'not set yet'}. Tempo: ${song.meta.tempo} beats per minute. Time signature: ${song.meta.timeSignature.join('/')}. Genre: ${song.meta.genre}.`,
      `Started ${when(song.createdAt)}, last changed ${when(song.updatedAt)}.`,
      'Parts:',
      ...song.sections.map((s, i) => partLine(song, s, i)),
      `Song shape: ${shapeText(song)} (${lengthText(song)}).`,
      `Recordings: ${recNames.length ? recNames.join(', ') : 'none'}.`,
    ].join('\n');
    return { summary: `Read "${song.title}"`, output };
  },

  async read_part(ctx, a) {
    const song = await loadSong(ctx, await findSongId(ctx, a.need('project')));
    const part = findPart(song, a.need('part'));
    const lyrics = part.lyrics.filter((l) => l.trim());
    const output = [
      `${part.name} of "${song.title}" (${part.type}, ${plural(part.bars, 'bar')}${part.locked ? ', locked' : ''}). Time signature ${song.meta.timeSignature.join('/')}, key ${song.meta.key || 'not set'}.`,
      `Notes (bar:beat pitch length-in-beats; ? = unsure): ${part.melody.length ? formatNotes(part.melody, song.meta, flatsFor(song)) : 'none yet'}`,
      `Chords (one bar each, from bar 1): ${part.chords.length ? formatChords(part.chords, part.bars, song.meta) : 'none yet'}`,
      `Lyrics:${lyrics.length ? '\n' + part.lyrics.join('\n') : ' none yet'}`,
    ].join('\n');
    return { summary: `Read ${part.name} of "${song.title}"`, output };
  },

  async read_lyrics_and_chords(ctx, a) {
    const song = await loadSong(ctx, await findSongId(ctx, a.need('project')));
    return { summary: `Read the chord sheet of "${song.title}"`, output: songToChordPro(song) };
  },

  async list_versions(ctx, a) {
    const song = await loadSong(ctx, await findSongId(ctx, a.need('project')));
    const howMany = a.whole('how_many', 1, 50) ?? 10;
    const versions = await ctx.store.versions(song.id);
    if (!versions.length) return { summary: 'No earlier versions', output: `"${song.title}" has no earlier versions saved yet.` };
    const lines = versions.slice(0, howMany).map((v) => `- version ${v.version}: saved ${when(v.savedAt)}. Next came: ${v.note.replace(/^Before /, '')}.`);
    return {
      summary: `Listed ${plural(Math.min(howMany, versions.length), 'version')} of "${song.title}"`,
      output: `Earlier versions of "${song.title}", newest first. Pass a version name to undo_change to go back to it.\n${lines.join('\n')}`,
    };
  },

  async open_in_studio(ctx, a) {
    const id = await findSongId(ctx, a.need('project'));
    const song = await loadSong(ctx, id);
    const ws = a.text('workspace');
    const map: Record<string, string> = { capture: 'record', record: 'record', tune: 'melody', melody: 'melody', harmony: 'chords', chords: 'chords', words: 'lyrics', lyrics: 'lyrics', arrange: 'song', shape: 'song', sheet: 'sheet' };
    const workspace = ws ? map[norm(ws)] : null;
    if (ws && !workspace) throw new UserError(`"${ws}" isn't a workspace. Use capture, tune, harmony, words, arrange or sheet.`);
    await ctx.beforeChange?.(id);
    if (!ctx.openInStudio || !(await ctx.openInStudio(id, workspace))) throw new UserError('The studio window could not be opened.');
    return { summary: `Opened "${song.title}" in the studio`, output: `The studio window now shows "${song.title}"${ws ? ` in the ${ws} workspace` : ''}.` };
  },

  async create_project(ctx, a) {
    const title = a.need('title');
    let song = createSong(title, ctx.now?.());
    const meta: Partial<Song['meta']> = {};
    const key = a.text('key');
    if (key) meta.key = keyName(key);
    const tempo = a.number('tempo');
    if (tempo !== undefined) {
      if (tempo < 20 || tempo > 400) throw new UserError('"tempo" should be from 20 to 400 beats per minute.');
      meta.tempo = tempo;
    }
    const ts = a.text('time_signature');
    if (ts) meta.timeSignature = timeSignature(ts);
    const g = a.text('genre');
    if (g) meta.genre = genre(g);
    song = updateMeta(song, meta);
    const shape = a.text('shape');
    if (shape) song = applyFormTemplate(song, template(shape));
    const memo = a.text('voice_memo');
    if (memo) {
      try {
        if (!(await fs.stat(memo)).isFile()) throw new Error();
      } catch {
        throw new UserError(`There's no audio file at "${memo}".`);
      }
    }
    const saved = await ctx.store.save(song, { now: ctx.now?.() });
    ctx.changed?.([saved.id]);
    let output = `Started "${saved.title}" (id ${saved.id}) with parts ${saved.sections.map((s) => s.name).join(', ')}; song shape ${shapeText(saved)}. Key ${saved.meta.key || 'not set yet'}, ${saved.meta.tempo} beats per minute, ${saved.meta.timeSignature.join('/')}.`;
    if (memo) {
      const job = () => readVoiceMemo(ctx, saved, memo);
      if (ctx.background) ctx.background(job);
      else await job();
      output += ` The voice memo is being turned into tune notes for ${saved.sections[0].name}; that takes about a minute, and a tune_ready notice says when it's done.`;
    }
    output += ` To remove it again, use delete_project.`;
    return { summary: `Started the song "${saved.title}"`, output };
  },

  async duplicate_project(ctx, a) {
    const original = await loadSong(ctx, await findSongId(ctx, a.need('project')));
    await ctx.beforeChange?.(original.id);
    const fresh = await loadSong(ctx, original.id);
    const ids = new Map(fresh.sections.map((s) => [s.id, newId('sec')]));
    const now = (ctx.now?.() ?? new Date()).toISOString();
    const copy: Song = {
      ...fresh,
      id: newId('song'),
      title: a.text('new_name') ?? `${fresh.title} (copy)`,
      createdAt: now,
      sections: fresh.sections.map((s) => ({ ...s, id: ids.get(s.id)! })),
      form: fresh.form.map((id) => ids.get(id)!),
    };
    const saved = await ctx.store.save(copy, { now: ctx.now?.() });
    const recs = await ctx.store.loadRecordings(fresh.id);
    for (const r of recs) if (ids.has(r.sectionId)) await ctx.store.saveRecording({ ...r, songId: saved.id, sectionId: ids.get(r.sectionId)! });
    ctx.changed?.([saved.id]);
    return {
      summary: `Copied "${fresh.title}"`,
      output: `Made "${saved.title}" (id ${saved.id}), a full copy of "${fresh.title}"${recs.length ? ` with ${plural(recs.length, 'recording')}` : ''}. The original is unchanged.`,
    };
  },

  async export_lead_sheet(ctx, a) {
    const song = await loadSong(ctx, await findSongId(ctx, a.need('project')));
    const format = norm(a.text('format') ?? 'sheet music');
    let file: string;
    if (['sheet music', 'musicxml', 'sheet', 'lead sheet', 'xml'].includes(format)) {
      file = await exportFile(ctx, a.text('folder'), fileBaseFor(song), '.musicxml', songToMusicXml(song));
    } else if (['chord sheet', 'chordpro', 'text', 'chords', 'txt'].includes(format)) {
      file = await exportFile(ctx, a.text('folder'), fileBaseFor(song) + '-chords', '.txt', songToChordPro(song));
    } else {
      throw new UserError(`"${format}" isn't a lead sheet format. Use "sheet music" or "chord sheet".`);
    }
    return {
      summary: `Saved the lead sheet of "${song.title}"`,
      output: `Saved the lead sheet of "${song.title}" as ${file}.${file.endsWith('.musicxml') ? ' It opens in MuseScore and most notation programs.' : ''}`,
    };
  },

  async export_midi(ctx, a) {
    const song = await loadSong(ctx, await findSongId(ctx, a.need('project')));
    const file = await exportFile(ctx, a.text('folder'), fileBaseFor(song), '.mid', songToMidi(song));
    return { summary: `Saved "${song.title}" as MIDI`, output: `Saved "${song.title}" as the MIDI file ${file}, with the tune, chords and backing parts on separate tracks.` };
  },

  async backup_project(ctx, a) {
    const id = await findSongId(ctx, a.need('project'));
    await ctx.beforeChange?.(id);
    const song = await loadSong(ctx, id);
    const file = await exportFile(ctx, a.text('folder'), fileBaseFor(song), '.musicality.json', songToFileText(song));
    return { summary: `Saved a copy of "${song.title}"`, output: `Saved a complete copy of "${song.title}" as ${file}. It opens in Spark Catcher on any computer (import_project).` };
  },

  async import_project(ctx, a) {
    const file = a.need('file');
    let text: string;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch {
      throw new UserError(`There's no file at "${file}".`);
    }
    const { added } = await importSongs(ctx.store, text, { copyIfPresent: true });
    ctx.changed?.(added.map((s) => s.id));
    return {
      summary: `Brought in ${plural(added.length, 'song')}`,
      output: `Brought in ${added.map((s) => `"${s.title}" (id ${s.id})`).join(', ')} from ${file}. To remove ${added.length === 1 ? 'it' : 'them'} again, use delete_project.`,
    };
  },

  async restore_project(ctx, a) {
    const name = a.need('project');
    const trash = await ctx.store.listTrash();
    const matches = trash.filter((t) => t.id === name || norm(t.title) === norm(name));
    const unique = [...new Map(matches.map((m) => [m.id, m])).values()];
    if (unique.length === 0) {
      throw new UserError(`There's no deleted song called "${name}" in the Trash.${trash.length ? ` The Trash has: ${trash.slice(0, 10).map((t) => `"${t.title}"`).join(', ')}.` : ' The Trash is empty.'}`);
    }
    if (unique.length > 1) throw new UserError(`More than one deleted song is called "${name}": ${unique.map((t) => `id ${t.id} (deleted ${when(t.deletedAt)})`).join('; ')}. Use the id.`);
    const song = await ctx.store.restore(unique[0].id);
    ctx.changed?.([song.id]);
    return { summary: `Brought back "${song.title}"`, output: `"${song.title}" (id ${song.id}) is back in Ian's songs, with its recordings and versions.` };
  },

  async rename_project(ctx, a) {
    const title = a.need('new_name');
    return change(ctx, a.need('project'), (s) => `renamed "${s.title}" to "${title}"`, (song) => ({
      song: renameSong(song, title),
      summary: `Renamed "${song.title}" to "${title}"`,
      output: `Renamed "${song.title}" to "${title}".`,
    }));
  },

  async set_song_details(ctx, a) {
    const meta: Partial<Song['meta']> = {};
    const said: string[] = [];
    const key = a.text('key');
    if (key) meta.key = keyName(key);
    const tempo = a.number('tempo');
    if (tempo !== undefined) {
      if (tempo < 20 || tempo > 400) throw new UserError('"tempo" should be from 20 to 400 beats per minute.');
      meta.tempo = tempo;
    }
    const ts = a.text('time_signature');
    if (ts) meta.timeSignature = timeSignature(ts);
    const g = a.text('genre');
    if (g) meta.genre = genre(g);
    if (Object.keys(meta).length === 0) throw new UserError('Give at least one of key, tempo, time_signature or genre.');
    if (meta.key) said.push(`key ${meta.key}`);
    if (meta.tempo !== undefined) said.push(`tempo ${meta.tempo}`);
    if (meta.timeSignature) said.push(`time signature ${meta.timeSignature.join('/')}`);
    if (meta.genre) said.push(`genre ${meta.genre}`);
    return change(ctx, a.need('project'), `set ${said.join(', ')}`, (song) => {
      let next = updateMeta(song, meta);
      // Notes stay on their beats. A new time signature only regroups the
      // beats into bars, so parts get enough bars to still hold every note.
      let note = '';
      if (meta.timeSignature) {
        for (const s of next.sections) next = fit(next, s, {});
        note = ' Notes kept their beats; only the bar lines moved.';
      }
      if (meta.key) note += ' Only the key name changed; no notes moved (transpose_song moves notes).';
      return {
        song: next,
        summary: `Set ${said.join(', ')} for "${song.title}"`,
        output: `"${song.title}" now has ${said.join(', ')}.${note}`,
      };
    });
  },

  async edit_part(ctx, a) {
    const newName = a.text('new_name');
    const type = a.text('type');
    const bars = a.whole('bars', 1, 256);
    const locked = a.yesNo('locked');
    if (newName === undefined && type === undefined && bars === undefined && locked === undefined) {
      throw new UserError('Give at least one of new_name, type, bars or locked.');
    }
    const partName = a.need('part');
    return change(ctx, a.need('project'), `edited the part ${partName}`, (song) => {
      const part = findPart(song, partName);
      const changes: Partial<Section> = {};
      const said: string[] = [];
      if (newName !== undefined) {
        if (song.sections.some((s) => s.id !== part.id && norm(s.name) === norm(newName))) {
          throw new UserError(`"${song.title}" already has a part called "${newName}".`);
        }
        changes.name = newName;
        said.push(`renamed it "${newName}"`);
      }
      if (type !== undefined) {
        changes.type = partType(type);
        said.push(`made it a ${changes.type}`);
      }
      if (bars !== undefined) {
        const barTicks = ticksPerBar(song.meta);
        const lastEnd = Math.max(0, ...part.melody.map((n) => n.tick + n.dur), ...part.chords.map((c) => c.tick + c.dur));
        if (bars * barTicks < lastEnd) {
          throw new UserError(`"${part.name}" has notes or chords up to bar ${Math.ceil(lastEnd / barTicks)}, so it can't be ${plural(bars, 'bar')} long. Remove those first.`);
        }
        changes.bars = bars;
        said.push(`made it ${plural(bars, 'bar')} long`);
      }
      if (locked !== undefined) {
        changes.locked = locked;
        said.push(locked ? 'locked it' : 'unlocked it');
      }
      return {
        song: updateSection(song, part.id, changes),
        summary: `Changed ${part.name} of "${song.title}"`,
        output: `In "${song.title}", ${part.name}: ${said.join(', ')}.`,
      };
    });
  },

  async add_part(ctx, a) {
    const type = partType(a.need('type'));
    const name = a.text('name');
    const bars = a.whole('bars', 1, 256);
    const copyFrom = a.text('copy_from');
    return change(ctx, a.need('project'), `added a ${type} part`, (song) => {
      if (name && song.sections.some((s) => norm(s.name) === norm(name))) throw new UserError(`"${song.title}" already has a part called "${name}".`);
      const source = copyFrom ? findPart(song, copyFrom) : null;
      let next = addSection(song, type);
      const added = next.sections[next.sections.length - 1];
      const changes: Partial<Section> = {};
      if (name) changes.name = name;
      if (source) {
        changes.melody = source.melody.map(({ syllable: _s, ...n }) => n);
        changes.chords = source.chords.map((c) => ({ ...c }));
        changes.bars = source.bars;
      }
      if (bars) changes.bars = bars;
      next = updateSection(next, added.id, changes);
      // A shorter length than the copied tune needs is grown to fit it.
      next = fit(next, next.sections[next.sections.length - 1], {});
      const part = next.sections[next.sections.length - 1];
      return {
        song: next,
        summary: `Added ${part.name} to "${song.title}"`,
        output: `Added "${part.name}" (${part.type}, ${plural(part.bars, 'bar')}) to "${song.title}"${source ? `, with the tune and chords of ${source.name}` : ''}. Song shape: ${shapeText(next)}.`,
      };
    });
  },

  async set_song_shape(ctx, a) {
    const order = a.text('order');
    const shape = a.text('shape');
    if (!order && !shape) throw new UserError('Give either "order" (part names in order) or "shape".');
    if (order && shape) throw new UserError('Give "order" or "shape", not both.');
    return change(ctx, a.need('project'), 'changed the song shape', (song) => {
      let next: Song;
      if (shape) next = applyFormTemplate(song, template(shape));
      else {
        const names = order!
          .split(/,|→|->|\n/)
          .map((n) => n.trim())
          .filter(Boolean);
        if (!names.length) throw new UserError('The order is empty.');
        next = { ...song, form: names.map((n) => findPart(song, n).id) };
      }
      const added = next.sections.length - song.sections.length;
      return {
        song: next,
        summary: `Set the song shape of "${song.title}"`,
        output: `"${song.title}" now plays: ${shapeText(next)} (${lengthText(next)}).${added > 0 ? ` Added ${plural(added, 'empty part')} for it.` : ''} No part's contents changed.`,
      };
    });
  },

  async add_notes(ctx, a) {
    const partName = a.need('part');
    const text = a.need('notes');
    return change(ctx, a.need('project'), `added notes to ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      let notes: Note[];
      try {
        notes = parseNotes(text, song.meta);
      } catch (e) {
        throw new UserError(e instanceof TextError ? e.message : String(e));
      }
      const clash = overlaps([...part.melody, ...notes], song.meta);
      if (clash.length) throw new UserError(`No notes were added: some would sound at the same time as others (at ${clash.slice(0, 5).join('; ')}). The tune holds one note at a time.`);
      const next = fit(song, part, { melody: sortNotes([...part.melody, ...notes]) });
      const now = next.sections.find((s) => s.id === part.id)!;
      return {
        song: next,
        summary: `Added ${plural(notes.length, 'note')} to ${part.name}`,
        output: `Added ${plural(notes.length, 'note')} to ${part.name} of "${song.title}" (from ${position(notes[0].tick, song.meta)}). It now has ${plural(now.melody.length, 'note')} over ${plural(now.bars, 'bar')}.`,
      };
    });
  },

  async change_notes(ctx, a) {
    const partName = a.need('part');
    const shiftBeats = a.number('shift_beats');
    const shiftSemis = a.whole('shift_semitones', -48, 48);
    const check = a.yesNo('mark_checked');
    if (!shiftBeats && !shiftSemis && !check) throw new UserError('Give shift_beats, shift_semitones or mark_checked: yes.');
    return change(ctx, a.need('project'), `changed notes in ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      const [from, to] = barRange(a, part);
      const barTicks = ticksPerBar(song.meta);
      const inRange = (n: Note) => n.tick >= (from - 1) * barTicks && n.tick < to * barTicks;
      const chosen = part.melody.filter(inRange);
      if (!chosen.length) throw new UserError(`${part.name} has no notes in bars ${from}–${to}.`);
      const dTicks = Math.round((shiftBeats ?? 0) * beatTicks(song.meta));
      const moved = chosen.map((n) => {
        const m: Note = { ...n, tick: n.tick + dTicks, pitch: n.pitch + (shiftSemis ?? 0) };
        if (check) delete m.unsure;
        return m;
      });
      if (moved.some((n) => n.tick < 0)) throw new UserError('That would move notes before the start of the part.');
      if (moved.some((n) => n.pitch < 0 || n.pitch > 127)) throw new UserError('That would move notes out of range.');
      const others = part.melody.filter((n) => !inRange(n));
      const clash = overlaps([...others, ...moved], song.meta);
      if (clash.length) throw new UserError(`Nothing was changed: the moved notes would sound together with others (at ${clash.slice(0, 5).join('; ')}).`);
      const said = [
        dTicks ? `moved ${dTicks > 0 ? 'later' : 'earlier'} by ${plural(Math.abs(shiftBeats!), 'beat')}` : '',
        shiftSemis ? `moved ${shiftSemis > 0 ? 'up' : 'down'} ${plural(Math.abs(shiftSemis), 'semitone')}` : '',
        check ? 'marked as checked' : '',
      ].filter(Boolean);
      return {
        song: fit(song, part, { melody: sortNotes([...others, ...moved]) }),
        summary: `Changed ${plural(chosen.length, 'note')} in ${part.name}`,
        output: `In ${part.name} of "${song.title}", ${plural(chosen.length, 'note')} in bars ${from}–${to} were ${said.join(' and ')}.`,
      };
    });
  },

  async transpose_song(ctx, a) {
    const steps = a.whole('semitones', -24, 24)!;
    if (steps === 0) throw new UserError('"semitones" of 0 would change nothing.');
    return change(ctx, a.need('project'), `moved the song ${steps > 0 ? 'up' : 'down'} ${Math.abs(steps)} semitones`, (song) => {
      const locked = song.sections.filter((s) => s.locked && (s.melody.length || s.chords.length));
      if (locked.length) throw new UserError(`Nothing was moved: ${locked.map((s) => s.name).join(', ')} ${locked.length === 1 ? 'is' : 'are'} locked. Unlock first with edit_part.`);
      const all = song.sections.flatMap((s) => s.melody);
      if (all.some((n) => n.pitch + steps < 0 || n.pitch + steps > 127)) throw new UserError('That would move notes out of range.');
      const newKey = song.meta.key ? transposeKey(song.meta.key, steps) : null;
      const flats = newKey ? (parseKey(newKey) as Key).flats : flatsFor(song);
      let next: Song = {
        ...song,
        sections: song.sections.map((s) => ({
          ...s,
          melody: s.melody.map((n) => ({ ...n, pitch: n.pitch + steps })),
          chords: s.chords.map((c) => ({ ...c, symbol: transposeChord(c.symbol, steps, flats) })),
        })),
      };
      if (newKey) next = updateMeta(next, { key: newKey });
      return {
        song: next,
        summary: `Moved "${song.title}" ${steps > 0 ? 'up' : 'down'} ${plural(Math.abs(steps), 'semitone')}`,
        output: `Moved every note and chord of "${song.title}" ${steps > 0 ? 'up' : 'down'} ${plural(Math.abs(steps), 'semitone')}.${newKey ? ` The key is now ${newKey} (was ${song.meta.key}).` : ''}`,
      };
    });
  },

  async set_chords(ctx, a) {
    const partName = a.need('part');
    const text = a.need('chords');
    const fromBar = a.whole('from_bar', 1, 256) ?? 1;
    return change(ctx, a.need('project'), `set chords in ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      let parsed;
      try {
        parsed = parseChords(text, fromBar, song.meta);
      } catch (e) {
        throw new UserError(e instanceof TextError ? e.message : String(e));
      }
      if (parsed.lastBar > 256) throw new UserError('That would run past bar 256.');
      const chords = replaceChordsInBars(part.chords, parsed.chords, parsed.firstBar, parsed.lastBar, song.meta);
      const next = fit(song, part, { chords });
      const now = next.sections.find((s) => s.id === part.id)!;
      return {
        song: next,
        summary: `Set chords in ${part.name} of "${song.title}"`,
        output: `Set the chords of ${part.name}, bars ${parsed.firstBar}–${parsed.lastBar}. Its chords now: ${formatChords(now.chords, now.bars, song.meta)}`,
      };
    });
  },

  async suggest_chords(ctx, a) {
    const partName = a.need('part');
    const onlyEmpty = a.yesNo('fill_only_empty') ?? true;
    return change(ctx, a.need('project'), `let the app pick chords for ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      if (!part.melody.length) throw new UserError(`${part.name} has no tune yet, so there's nothing to fit chords to.`);
      const key = parseKey(song.meta.key) ?? parseKey(guessKey(song.sections.flatMap((s) => s.melody))[0]?.name ?? '') ?? parseKey('C major')!;
      const barTicks = ticksPerBar(song.meta);
      const best = suggestChords(part.melody, key, part.bars, barTicks, beatTicks(song.meta), 1)[0];
      if (!best) throw new UserError('No chords could be found for that tune.');
      let chords = [...part.chords];
      const filled: number[] = [];
      best.symbols.forEach((symbol, b) => {
        const start = b * barTicks;
        const taken = chords.some((c) => c.tick < start + barTicks && c.tick + c.dur > start);
        if (taken && onlyEmpty) return;
        chords = replaceChordsInBars(chords, [{ tick: start, dur: barTicks, symbol }], b + 1, b + 1, song.meta);
        filled.push(b + 1);
      });
      if (!filled.length) throw new UserError(`Every bar of ${part.name} already has a chord. Use fill_only_empty: no to replace them.`);
      const next = updateSection(song, part.id, { chords });
      return {
        song: next,
        summary: `Picked chords for ${plural(filled.length, 'bar')} of ${part.name}`,
        output: `Picked chords for bars ${filled.join(', ')} of ${part.name} ("${best.name}", in ${song.meta.key || `${pitchName(key.tonic + 60, key.flats).replace(/-?\d+$/, '')} ${key.mode}, guessed from the tune`}). Its chords now: ${formatChords(chords, part.bars, song.meta)}`,
      };
    });
  },

  async set_lyrics(ctx, a) {
    const partName = a.need('part');
    const text = a.need('lyrics');
    const addToEnd = a.yesNo('add_to_end') ?? false;
    return change(ctx, a.need('project'), `wrote lyrics for ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      const lines = text
        .split(/\r?\n|\s+\/\s+/)
        .map((l) => l.trim())
        .filter(Boolean);
      const lyrics = addToEnd ? [...part.lyrics.filter((l) => l.trim()), ...lines] : lines;
      const changes: Partial<Section> = { lyrics };
      let fitNote = ' The part has no tune yet, so the words are not on notes.';
      if (part.melody.length) {
        const placed = placeSyllables(part.melody, splitLyrics(lyrics.join('\n')));
        changes.melody = placed.notes;
        fitNote = placed.leftover.length
          ? ` The words have ${plural(placed.leftover.length, 'more syllable')} than the tune has notes.`
          : placed.emptyNotes
            ? ` ${plural(placed.emptyNotes, 'note')} at the end got no syllable.`
            : ' Every note got one syllable.';
      }
      return {
        song: updateSection(song, part.id, changes),
        summary: `Wrote ${plural(lines.length, 'lyric line')} in ${part.name}`,
        output: `${part.name} of "${song.title}" now has these words:\n${lyrics.join('\n')}\n${fitNote.trim()}`,
      };
    });
  },

  async fill_empty_part(ctx, a) {
    const partName = a.need('part');
    const idea = a.whole('idea', 1, 99) ?? 1;
    return change(ctx, a.need('project'), `wrote a starting tune for ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      if (part.melody.length) throw new UserError(`${part.name} already has notes, so it wasn't filled. Use remove_notes first if Ian wants a new idea.`);
      const s = suggestSection(song, part.id, idea);
      if (!s) throw new UserError('No idea could be made: another part needs a tune first.');
      return {
        song: fit(song, part, { melody: s.melody, chords: s.chords }),
        summary: `Wrote a starting idea for ${part.name}`,
        output: `${part.name} of "${song.title}" now has ${plural(s.melody.length, 'note')} and ${plural(s.chords.length, 'chord')}: ${s.description} Try idea ${idea + 1} (after undo_change) for another one.`,
      };
    });
  },

  async undo_change(ctx, a) {
    const id = await findSongId(ctx, a.need('project'));
    const versionName = a.text('version');
    const versions = await ctx.store.versions(id);
    const v = versionName ? versions.find((x) => x.version === versionName) : versions[0];
    if (!v) throw new UserError(versionName ? `There's no version "${versionName}". Use list_versions to see them.` : 'There are no earlier versions to go back to.');
    const old = await ctx.store.loadVersion(id, v.version);
    if (!old) throw new UserError('That version could not be read.');
    return change(ctx, id, 'undo', (song) => ({
      song: { ...old, id: song.id },
      summary: `Undid a change to "${song.title}"`,
      output: `"${old.title}" is back the way it was at ${when(v.savedAt)}, before: ${v.note.replace(/^Before /, '')}.`,
    }));
  },

  async remove_notes(ctx, a) {
    const partName = a.need('part');
    const pitchText = a.text('pitch');
    const pitch = pitchText ? parsePitch(pitchText) : null;
    if (pitchText && pitch === null) throw new UserError(`"${pitchText}" isn't a note name. Write it like "F#4" (C4 is middle C).`);
    return change(ctx, a.need('project'), `removed notes from ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      const [from, to] = barRange(a, part);
      const barTicks = ticksPerBar(song.meta);
      const goes = (n: Note) => n.tick >= (from - 1) * barTicks && n.tick < to * barTicks && (pitch === null || n.pitch === pitch);
      const removed = part.melody.filter(goes);
      if (!removed.length) throw new UserError(`${part.name} has no ${pitchText ? `${pitchText} ` : ''}notes in bars ${from}–${to}, so nothing was removed.`);
      return {
        song: updateSection(song, part.id, { melody: part.melody.filter((n) => !goes(n)) }),
        summary: `Removed ${plural(removed.length, 'note')} from ${part.name}`,
        output: `Removed ${plural(removed.length, 'note')} from bars ${from}–${to} of ${part.name} in "${song.title}": ${formatNotes(removed, song.meta, flatsFor(song))}.`,
      };
    });
  },

  async remove_part(ctx, a) {
    const partName = a.need('part');
    return change(ctx, a.need('project'), `removed the part ${partName}`, (song) => {
      const part = unlocked(findPart(song, partName));
      if (song.sections.length === 1) throw new UserError(`${part.name} is the only part of "${song.title}", so it was kept.`);
      const next = removeSection(song, part.id);
      return {
        song: next,
        summary: `Removed ${part.name} from "${song.title}"`,
        output: `Removed "${part.name}" from "${song.title}". Song shape now: ${shapeText(next)}. Its recording, if any, is kept for undo.`,
      };
    });
  },

  async delete_project(ctx, a) {
    const id = await findSongId(ctx, a.need('project'));
    await ctx.beforeChange?.(id);
    const song = await loadSong(ctx, id);
    await ctx.store.trash(id, ctx.now?.());
    ctx.changed?.([id]);
    return {
      summary: `Moved "${song.title}" to the Trash`,
      output: `Moved "${song.title}" (id ${id}) and its recordings to Spark Catcher's Trash folder. To bring it back, use restore_project.`,
    };
  },
};

for (const c of COMMANDS) if (!handlers[c.name]) throw new Error(`No handler for ${c.name}`);

/** Runs one command and always answers with a reply, never throws. */
export async function runCommand(ctx: Context, name: string, args: unknown): Promise<Reply> {
  const spec = COMMANDS.find((c) => c.name === name);
  if (!spec) return { ok: false, error: `Spark Catcher has no command called "${name}".` };
  if (args !== undefined && args !== null && (typeof args !== 'object' || Array.isArray(args))) {
    return { ok: false, error: 'The command\'s inputs were not readable.' };
  }
  try {
    const result = await handlers[name](ctx, new ArgReader(spec, (args ?? {}) as Args));
    return { ok: true, summary: result.summary.slice(0, 200), output: result.output.slice(0, 20000) };
  } catch (e) {
    if (e instanceof UserError || e instanceof StoreError) return { ok: false, error: e.message };
    return { ok: false, error: `Something went wrong in Spark Catcher: ${e instanceof Error ? e.message : String(e)}` };
  }
}
