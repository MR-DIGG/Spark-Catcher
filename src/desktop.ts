/**
 * The bridge to the Spark Catcher Studio PC app.
 *
 * In the PC app, songs and recordings are kept as files in
 * Documents\Spark Catcher, and the app's background part (which also talks
 * to Truly) reads and writes them. The page reaches that part through
 * `window.sparkDesktop`. When the page runs in a plain browser (during
 * development and in the tests) the bridge is missing and songs stay in the
 * browser's own storage.
 */
import type { Song } from './song/model';
import type { SongSummary, StoredRecording } from './song/storage';

export interface TrashedSong {
  id: string;
  title: string;
  deletedAt: string;
}

export interface ImportReport {
  added: string[];
  skipped: string[];
}

export interface SparkDesktop {
  listSongs(): Promise<SongSummary[]>;
  loadSong(id: string): Promise<unknown>;
  saveSong(song: Song): Promise<Song>;
  /** Moves a song and its recordings to the Trash folder. */
  deleteSong(id: string): Promise<void>;
  listTrash(): Promise<TrashedSong[]>;
  restoreSong(id: string): Promise<void>;
  loadRecordings(songId: string): Promise<StoredRecording[]>;
  saveRecording(recording: StoredRecording): Promise<void>;
  /** Brings in songs from a song file or a "Save all songs" file of the browser version. */
  importText(text: string): Promise<ImportReport>;
  /** The folder songs are kept in, for showing to the user. */
  dataFolder(): Promise<string>;
  openDataFolder(): Promise<void>;
  /** Called when songs were changed outside this window (by Truly). Returns a function that stops listening. */
  onSongsChanged(callback: (ids: string[]) => void): () => void;
  /** Called when Truly asks the studio to show a song. */
  onOpenSong(callback: (id: string, workspace: string | null) => void): () => void;
  /** Called before Truly changes a song: unsaved edits should be saved now. */
  onFlush(callback: () => Promise<void>): () => void;
  /** Called when the app needs an audio file turned into samples (voice memos given to Truly). */
  onDecodeAudio(callback: (bytes: ArrayBuffer) => Promise<{ samples: Float32Array; sampleRate: number }>): () => void;
}

/** The PC app's bridge, or null in a plain browser. */
export function desktop(): SparkDesktop | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { sparkDesktop?: SparkDesktop }).sparkDesktop ?? null;
}
