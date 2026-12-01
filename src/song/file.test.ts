import { describe, expect, it } from 'vitest';
import { createSong, SongFormatError } from './model';
import { fileNameFor, songFromFileText, songToFileText } from './file';

describe('song files', () => {
  it('round-trips a song through file text', () => {
    const song = createSong('Morning Light');
    expect(songFromFileText(songToFileText(song))).toEqual(song);
  });

  it('rejects text that is not JSON', () => {
    expect(() => songFromFileText('hello')).toThrowError(SongFormatError);
  });

  it('builds a safe file name from the title', () => {
    expect(fileNameFor(createSong('  Hold On (Demo #2)! '))).toBe('hold-on-demo-2.musicality.json');
    expect(fileNameFor(createSong('???'))).toBe('song.musicality.json');
  });
});
