/**
 * "All songs" files: every song and its recordings in one file, made by
 * "Save all songs" in the browser version so they can be brought into the
 * Spark Catcher Studio PC app.
 */
import { parseSong, SongFormatError, type Song } from './model';
import { songFromFileText } from './file';
import type { StoredRecording } from './storage';

export const BACKUP_EXTENSION = '.sparkcatcher-backup.json';
const MARK = 'sparkCatcherBackup';

interface RecordingJson {
  songId: string;
  sectionId: string;
  sampleRate: number;
  startAt: number | null;
  /** The samples as 32-bit floats, little-endian, in base64. */
  samples: string;
}

export interface Backup {
  songs: Song[];
  recordings: StoredRecording[];
}

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function makeBackup(songs: Song[], recordings: StoredRecording[], now = new Date()): string {
  const recs: RecordingJson[] = recordings.map((r) => ({
    songId: r.songId,
    sectionId: r.sectionId,
    sampleRate: r.sampleRate,
    startAt: r.startAt,
    samples: toBase64(new Uint8Array(r.samples.buffer, r.samples.byteOffset, r.samples.byteLength)),
  }));
  return JSON.stringify({ [MARK]: 1, createdAt: now.toISOString(), songs, recordings: recs }) + '\n';
}

/**
 * Reads an "all songs" file, or a single song file (which gives one song and
 * no recordings). Throws a SongFormatError with a plain message otherwise.
 */
export function readSongsFile(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SongFormatError('This file is not a Spark Catcher song file (it is not valid JSON).');
  }
  if (typeof data !== 'object' || data === null || !(MARK in data)) return { songs: [songFromFileText(text)], recordings: [] };
  const o = data as { songs?: unknown; recordings?: unknown };
  if (!Array.isArray(o.songs)) throw new SongFormatError('This "all songs" file has no song list.');
  const songs = o.songs.map((s) => parseSong(s));
  const recordings: StoredRecording[] = [];
  for (const r of Array.isArray(o.recordings) ? (o.recordings as RecordingJson[]) : []) {
    if (typeof r?.songId !== 'string' || typeof r.sectionId !== 'string' || typeof r.samples !== 'string') continue;
    if (typeof r.sampleRate !== 'number' || !(r.sampleRate > 0)) continue;
    const bytes = fromBase64(r.samples);
    const samples = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4));
    recordings.push({
      songId: r.songId,
      sectionId: r.sectionId,
      sampleRate: r.sampleRate,
      startAt: typeof r.startAt === 'number' ? r.startAt : null,
      samples: new Float32Array(samples),
    });
  }
  return { songs, recordings };
}
