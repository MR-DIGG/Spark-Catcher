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
}

export interface SongSummary {
  id: string;
  title: string;
  updatedAt: string;
}

const DB_NAME = 'musicality';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<MusicalityDB>> | null = null;

function db(): Promise<IDBPDatabase<MusicalityDB>> {
  dbPromise ??= openDB<MusicalityDB>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      const store = database.createObjectStore('songs', { keyPath: 'id' });
      store.createIndex('updatedAt', 'updatedAt');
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
  await (await db()).delete('songs', id);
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
