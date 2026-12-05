import { describe, expect, it } from 'vitest';
import { makeBackup, readSongsFile } from './backup';
import { createSong } from './model';
import { songToFileText } from './file';

describe('"all songs" files', () => {
  it('carry songs and recordings to the PC app unchanged', () => {
    const a = createSong('One');
    const b = createSong('Two');
    const samples = new Float32Array([0, 0.25, -1, 0.5]);
    const back = readSongsFile(makeBackup([a, b], [{ songId: a.id, sectionId: a.sections[0].id, samples, sampleRate: 16000, startAt: 1.5 }]));
    expect(back.songs).toEqual([a, b]);
    expect(back.recordings).toHaveLength(1);
    expect(Array.from(back.recordings[0].samples)).toEqual([0, 0.25, -1, 0.5]);
    expect(back.recordings[0]).toMatchObject({ songId: a.id, sampleRate: 16000, startAt: 1.5 });
  });

  it('also read a single song file', () => {
    const a = createSong('Solo');
    expect(readSongsFile(songToFileText(a)).songs).toEqual([a]);
  });

  it('explain a file that is not a song', () => {
    expect(() => readSongsFile('hello')).toThrow(/not a Spark Catcher song file/);
  });
});
