/**
 * Where songs are kept.
 *
 * In the Spark Catcher Studio PC app, songs and recordings are files in
 * Documents\Spark Catcher, handled by the app's background part (see
 * desktop.ts). In a plain browser (development and tests) they are kept
 * inside the browser (IndexedDB).
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { parseSong, type Song } from './model';
import { desktop } from '../desktop';

interface MusicalityDB extends DBSchema {
  songs: {
    key: string;
    value: Song;
    indexes: { updatedAt: string };
  };
  recordings: {
    key: string;
    value: StoredRecording;
    indexes: { songId: string };
  };
}

/**
 * A recording kept with a section of a song, so the songwriter can keep
 * listening to it while fixing notes, even after closing the browser.
 */
export interface StoredRecording {
  sectionId: string;
  songId: string;
  samples: Float32Array;
  sampleRate: number;
  /** Seconds into the recording where bar 1 starts; null until the beat is found. */
  startAt: number | null;
}

export interface SongSummary {
  id: string;
  title: string;
  updatedAt: string;
}

const DB_NAME = 'musicality';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<MusicalityDB>> | null = null;

function db(): Promise<IDBPDatabase<MusicalityDB>> {
  dbPromise ??= openDB<MusicalityDB>(DB_NAME, DB_VERSION, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        const store = database.createObjectStore('songs', { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt');
      }
      if (oldVersion < 2) {
        const recordings = database.createObjectStore('recordings', { keyPath: 'sectionId' });
        recordings.createIndex('songId', 'songId');
      }
    },
  });
  return dbPromise;
}

/** Saves a song and returns the stored copy with a fresh updatedAt time. */
export async function saveSong(song: Song, now = new Date()): Promise<Song> {
  const pc = desktop();
  if (pc) return parseSong(await pc.saveSong({ ...song, updatedAt: now.toISOString() }));
  const stored: Song = { ...song, updatedAt: now.toISOString() };
  await (await db()).put('songs', stored);
  return stored;
}

export async function loadSong(id: string): Promise<Song | undefined> {
  const pc = desktop();
  if (pc) {
    const raw = await pc.loadSong(id);
    return raw ? parseSong(raw) : undefined;
  }
  const raw = await (await db()).get('songs', id);
  return raw === undefined ? undefined : parseSong(raw);
}

/** All saved songs, most recently changed first. */
export async function listSongs(): Promise<SongSummary[]> {
  const pc = desktop();
  if (pc) return pc.listSongs();
  const all = await (await db()).getAllFromIndex('songs', 'updatedAt');
  return all
    .reverse()
    .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
}

/** Deletes a song. In the PC app it goes to the Trash folder and can be brought back. */
export async function deleteSong(id: string): Promise<void> {
  const pc = desktop();
  if (pc) return pc.deleteSong(id);
  const database = await db();
  await database.delete('songs', id);
  for (const key of await database.getAllKeysFromIndex('recordings', 'songId', id)) await database.delete('recordings', key);
}

export async function saveRecording(recording: StoredRecording): Promise<void> {
  const pc = desktop();
  if (pc) return pc.saveRecording(recording);
  await (await db()).put('recordings', recording);
}

/** All recordings kept for a song's sections. */
export async function loadRecordings(songId: string): Promise<StoredRecording[]> {
  const pc = desktop();
  if (pc) return pc.loadRecordings(songId);
  return (await db()).getAllFromIndex('recordings', 'songId', songId);
}

/** Test helper: closes the connection so a test can start from a clean database. */
export async function resetStorageForTests(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
