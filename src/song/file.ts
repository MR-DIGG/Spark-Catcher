/**
 * Song project files (.musicality.json, a name kept from the app's first name so
 * older files still open): a lossless copy of a song that can be
 * downloaded as a backup and opened again later, on any computer.
 */
import { parseSong, SongFormatError, type Song } from './model';
import { saveFile } from './save';

export const FILE_EXTENSION = '.musicality.json';

export function songToFileText(song: Song): string {
  return JSON.stringify(song, null, 2) + '\n';
}

export function songFromFileText(text: string): Song {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SongFormatError('This file is not a Spark Catcher song (it is not valid JSON).');
  }
  return parseSong(data);
}

/** A safe file name, without extension, built from the song title. */
export function fileBaseFor(song: Song): string {
  const base = song.title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'song';
}

/** A safe file name built from the song title. */
export function fileNameFor(song: Song): string {
  return fileBaseFor(song) + FILE_EXTENSION;
}

/** Saves the song file to the user's computer. */
export function downloadSong(song: Song): Promise<void> {
  return saveFile(fileNameFor(song), new Blob([songToFileText(song)], { type: 'application/json' }));
}
