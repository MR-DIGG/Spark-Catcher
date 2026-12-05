/**
 * The song folder of the PC app: every song is a file, so songs are as safe
 * as any other document and can be backed up like one.
 *
 *   Documents\Spark Catcher\
 *     Songs\<song id>.musicality.json        one file per song
 *     Recordings\<song id>\<part id>.f32     the recorded audio of a part
 *     Recordings\<song id>\<part id>.json    its sample rate and where bar 1 starts
 *     Versions\<song id>\<time>.json         earlier versions, for undo
 *     Trash\<song id>\                       deleted songs, with their recordings
 *     Exports\                               lead sheets and MIDI files
 *
 * Nothing here ever deletes a song outright: deleting moves it to Trash,
 * and every change keeps the version before it.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseSong, type Song } from '../src/song/model';
import { songToFileText } from '../src/song/file';
import type { SongSummary, StoredRecording } from '../src/song/storage';

export const SONG_EXTENSION = '.musicality.json';
/** Earlier versions kept per song. */
export const VERSIONS_KEPT = 50;
/** Saves from the studio keep a version at most this often (changes by Truly always keep one). */
export const STUDIO_VERSION_EVERY_MS = 10 * 60 * 1000;

export interface VersionInfo {
  /** The version's name, used to put it back. */
  version: string;
  savedAt: string;
  /** What happened to the song right after this version, in plain words. */
  note: string;
  title: string;
}

export interface TrashInfo {
  id: string;
  title: string;
  deletedAt: string;
}

export class StoreError extends Error {}

const exists = (p: string) =>
  fs.access(p).then(
    () => true,
    () => false,
  );

/** Song ids come from files, so only plain ids are used in paths. */
function safeId(id: string): string {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new StoreError(`"${id}" is not a valid song id.`);
  return id;
}

async function writeAtomic(file: string, data: string | Uint8Array): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

export class SongStore {
  readonly songsDir: string;
  readonly recordingsDir: string;
  readonly versionsDir: string;
  readonly trashDir: string;
  readonly exportsDir: string;
  private lastVersionAt = new Map<string, number>();

  constructor(readonly root: string) {
    this.songsDir = path.join(root, 'Songs');
    this.recordingsDir = path.join(root, 'Recordings');
    this.versionsDir = path.join(root, 'Versions');
    this.trashDir = path.join(root, 'Trash');
    this.exportsDir = path.join(root, 'Exports');
  }

  private songFile(id: string): string {
    return path.join(this.songsDir, safeId(id) + SONG_EXTENSION);
  }

  async init(): Promise<void> {
    for (const dir of [this.songsDir, this.recordingsDir, this.versionsDir, this.trashDir, this.exportsDir]) {
      await fs.mkdir(dir, { recursive: true });
    }
  }

  async has(id: string): Promise<boolean> {
    return exists(this.songFile(id));
  }

  async load(id: string): Promise<Song | undefined> {
    let text: string;
    try {
      text = await fs.readFile(this.songFile(id), 'utf8');
    } catch {
      return undefined;
    }
    return parseSong(JSON.parse(text));
  }

  /** Every song, most recently changed first. Files that can't be read are skipped. */
  async loadAll(): Promise<Song[]> {
    let names: string[] = [];
    try {
      names = await fs.readdir(this.songsDir);
    } catch {
      return [];
    }
    const songs: Song[] = [];
    for (const name of names) {
      if (!name.endsWith(SONG_EXTENSION)) continue;
      try {
        songs.push(parseSong(JSON.parse(await fs.readFile(path.join(this.songsDir, name), 'utf8'))));
      } catch {
        // A damaged or half-copied file: leave it alone.
      }
    }
    return songs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async list(): Promise<SongSummary[]> {
    return (await this.loadAll()).map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
  }

  /**
   * Saves a song with a fresh "changed" time. With a `note` (a change by
   * Truly) the version before it is always kept; studio saves keep one at
   * most every ten minutes.
   */
  async save(song: Song, options: { note?: string; now?: Date } = {}): Promise<Song> {
    const now = options.now ?? new Date();
    const valid = parseSong(song);
    const previous = await this.load(valid.id).catch(() => undefined);
    if (previous) {
      const last = this.lastVersionAt.get(valid.id) ?? 0;
      if (options.note || now.getTime() - last >= STUDIO_VERSION_EVERY_MS) {
        await this.keepVersion(previous, options.note ?? 'Edited in the studio', now);
      }
    }
    const stored: Song = { ...valid, updatedAt: now.toISOString() };
    await writeAtomic(this.songFile(stored.id), songToFileText(stored));
    return stored;
  }

  private async keepVersion(song: Song, note: string, now: Date): Promise<void> {
    const dir = path.join(this.versionsDir, safeId(song.id));
    await fs.mkdir(dir, { recursive: true });
    let name = now.toISOString().replace(/[:.]/g, '-');
    for (let n = 2; await exists(path.join(dir, name + '.json')); n++) name = `${now.toISOString().replace(/[:.]/g, '-')}_${n}`;
    await writeAtomic(path.join(dir, name + '.json'), JSON.stringify({ savedAt: now.toISOString(), note, song }));
    this.lastVersionAt.set(song.id, now.getTime());
    const all = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - VERSIONS_KEPT))) await fs.unlink(path.join(dir, old));
  }

  /** Earlier versions of a song, newest first. */
  async versions(id: string): Promise<VersionInfo[]> {
    const dir = path.join(this.versionsDir, safeId(id));
    let names: string[] = [];
    try {
      names = (await fs.readdir(dir)).filter((f) => f.endsWith('.json'));
    } catch {
      return [];
    }
    const out: VersionInfo[] = [];
    for (const name of names.sort().reverse()) {
      try {
        const data = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
        out.push({ version: name.slice(0, -5), savedAt: data.savedAt, note: data.note, title: data.song?.title ?? '' });
      } catch {
        // skip damaged versions
      }
    }
    return out;
  }

  async loadVersion(id: string, version: string): Promise<Song | undefined> {
    if (!/^[A-Za-z0-9_-]+$/.test(version)) return undefined;
    try {
      const data = JSON.parse(await fs.readFile(path.join(this.versionsDir, safeId(id), version + '.json'), 'utf8'));
      return parseSong(data.song);
    } catch {
      return undefined;
    }
  }

  /** Moves a song, its recordings and its versions to the Trash folder. */
  async trash(id: string, now = new Date()): Promise<void> {
    const song = await this.load(id);
    if (!song) throw new StoreError('That song could not be found.');
    let dir = path.join(this.trashDir, safeId(id));
    // A song deleted, brought back and deleted again: keep both trashed copies.
    for (let n = 2; await exists(dir); n++) dir = path.join(this.trashDir, `${safeId(id)}_${n}`);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'deleted.json'), JSON.stringify({ id, title: song.title, deletedAt: now.toISOString() }));
    await fs.rename(this.songFile(id), path.join(dir, safeId(id) + SONG_EXTENSION));
    for (const [from, name] of [
      [path.join(this.recordingsDir, safeId(id)), 'Recordings'],
      [path.join(this.versionsDir, safeId(id)), 'Versions'],
    ]) {
      if (await exists(from)) await fs.rename(from, path.join(dir, name));
    }
    this.lastVersionAt.delete(id);
  }

  /** Songs in the Trash, most recently deleted first. */
  async listTrash(): Promise<(TrashInfo & { folder: string })[]> {
    let names: string[] = [];
    try {
      names = await fs.readdir(this.trashDir);
    } catch {
      return [];
    }
    const out: (TrashInfo & { folder: string })[] = [];
    for (const folder of names) {
      try {
        const info = JSON.parse(await fs.readFile(path.join(this.trashDir, folder, 'deleted.json'), 'utf8'));
        out.push({ id: info.id, title: info.title, deletedAt: info.deletedAt, folder });
      } catch {
        // not one of ours
      }
    }
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  /** Brings a song back from the Trash (the most recently deleted copy when there are several). */
  async restore(id: string): Promise<Song> {
    const entry = (await this.listTrash()).find((t) => t.id === id);
    if (!entry) throw new StoreError('That song is not in the Trash.');
    if (await this.has(id)) throw new StoreError(`A song with the same id is already in your songs ("${entry.title}").`);
    const dir = path.join(this.trashDir, entry.folder);
    await fs.mkdir(this.songsDir, { recursive: true });
    await fs.rename(path.join(dir, safeId(id) + SONG_EXTENSION), this.songFile(id));
    for (const [name, to] of [
      ['Recordings', path.join(this.recordingsDir, safeId(id))],
      ['Versions', path.join(this.versionsDir, safeId(id))],
    ]) {
      const from = path.join(dir, name);
      if ((await exists(from)) && !(await exists(to))) {
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.rename(from, to);
      }
    }
    // The folder is now empty apart from its note; it is left in place rather than deleted.
    await fs.rename(path.join(dir, 'deleted.json'), path.join(dir, 'restored.json'));
    const song = await this.load(id);
    if (!song) throw new StoreError('The song could not be read after bringing it back.');
    return song;
  }

  async saveRecording(rec: StoredRecording): Promise<void> {
    const dir = path.join(this.recordingsDir, safeId(rec.songId));
    const base = path.join(dir, safeId(rec.sectionId));
    const samples = rec.samples;
    await writeAtomic(base + '.f32', new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
    await writeAtomic(base + '.json', JSON.stringify({ sampleRate: rec.sampleRate, startAt: rec.startAt }));
  }

  async hasRecordings(songId: string): Promise<boolean> {
    try {
      return (await fs.readdir(path.join(this.recordingsDir, safeId(songId)))).some((f) => f.endsWith('.f32'));
    } catch {
      return false;
    }
  }

  async loadRecordings(songId: string): Promise<StoredRecording[]> {
    const dir = path.join(this.recordingsDir, safeId(songId));
    let names: string[] = [];
    try {
      names = await fs.readdir(dir);
    } catch {
      return [];
    }
    const out: StoredRecording[] = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const sectionId = name.slice(0, -5);
      try {
        const meta = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
        const bytes = await fs.readFile(path.join(dir, sectionId + '.f32'));
        const samples = new Float32Array(bytes.byteLength / 4);
        new Uint8Array(samples.buffer).set(bytes.subarray(0, samples.byteLength));
        out.push({ songId, sectionId, sampleRate: meta.sampleRate, startAt: meta.startAt ?? null, samples });
      } catch {
        // skip a damaged recording
      }
    }
    return out;
  }
}
