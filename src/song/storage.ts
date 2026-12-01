/**
 * Saves songs inside the browser (IndexedDB), so they survive closing the tab.
 * Browser storage can be cleared, so the app also offers file download
 * (see file.ts) as a backup.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { parseSong, type Song } from './model';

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
  const stored: Song = { ...song, updatedAt: now.toISOString() };
  await (await db()).put('songs', stored);
  return stored;
}

export async function loadSong(id: string): Promise<Song | undefined> {
  const raw = await (await db()).get('songs', id);
  return raw === undefined ? undefined : parseSong(raw);
}

/** All saved songs, most recently changed first. */
export async function listSongs(): Promise<SongSummary[]> {
  const all = await (await db()).getAllFromIndex('songs', 'updatedAt');
  return all
    .reverse()
    .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
}

export async function deleteSong(id: string): Promise<void> {
  const database = await db();
  await database.delete('songs', id);
  for (const key of await database.getAllKeysFromIndex('recordings', 'songId', id)) await database.delete('recordings', key);
}

export async function saveRecording(recording: StoredRecording): Promise<void> {
  await (await db()).put('recordings', recording);
}

/** All recordings kept for a song's sections. */
export async function loadRecordings(songId: string): Promise<StoredRecording[]> {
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
