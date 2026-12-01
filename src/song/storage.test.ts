import { beforeEach, describe, expect, it } from 'vitest';
import { createSong } from './model';
import { deleteSong, listSongs, loadSong, resetStorageForTests, saveSong } from './storage';

beforeEach(resetStorageForTests);

describe('browser storage', () => {
  it('saves a song and opens it again', async () => {
    const song = createSong('Saved');
    const stored = await saveSong(song, new Date('2026-12-01T10:00:00Z'));
    expect(stored.updatedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(await loadSong(song.id)).toEqual(stored);
  });

  it('lists songs most recently changed first', async () => {
    const a = createSong('A');
    const b = createSong('B');
    await saveSong(a, new Date('2026-12-01T10:00:00Z'));
    await saveSong(b, new Date('2026-12-01T11:00:00Z'));
    expect((await listSongs()).map((s) => s.title)).toEqual(['B', 'A']);
    await saveSong(a, new Date('2026-12-01T12:00:00Z'));
    expect((await listSongs()).map((s) => s.title)).toEqual(['A', 'B']);
  });

  it('deletes a song', async () => {
    const song = await saveSong(createSong());
    await deleteSong(song.id);
    expect(await loadSong(song.id)).toBeUndefined();
    expect(await listSongs()).toEqual([]);
  });
});
