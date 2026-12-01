import { beforeEach, describe, expect, it } from 'vitest';
import { createSong } from './model';
import { deleteSong, listSongs, loadRecordings, loadSong, resetStorageForTests, saveRecording, saveSong } from './storage';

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

  it('keeps recordings with a song, and deletes them with it', async () => {
    const song = await saveSong(createSong());
    const sectionId = song.sections[0].id;
    await saveRecording({ sectionId, songId: song.id, samples: new Float32Array([0.1, 0.2]), sampleRate: 16000, startAt: 0.5 });
    const [rec] = await loadRecordings(song.id);
    expect(rec.sectionId).toBe(sectionId);
    expect(rec.startAt).toBe(0.5);
    expect(Array.from(rec.samples)).toEqual([Math.fround(0.1), Math.fround(0.2)]);
    await deleteSong(song.id);
    expect(await loadRecordings(song.id)).toEqual([]);
  });
});
