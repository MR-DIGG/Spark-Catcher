// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SongStore, VERSIONS_KEPT } from './store';
import { createSong } from '../src/song/model';
import { renameSong } from '../src/song/edit';

let dir: string;
let store: SongStore;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'spark-store-'));
  store = new SongStore(dir);
  await store.init();
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('the song folder', () => {
  it('saves and lists songs, newest first', async () => {
    const a = await store.save(createSong('A'), { now: new Date('2026-12-01') });
    await store.save(createSong('B'), { now: new Date('2026-12-02') });
    expect((await store.list()).map((s) => s.title)).toEqual(['B', 'A']);
    expect((await store.load(a.id))?.title).toBe('A');
  });

  it('keeps earlier versions: every change by Truly, studio saves at most every ten minutes', async () => {
    let song = await store.save(createSong('V'), { now: new Date('2026-12-01T10:00:00Z') });
    song = await store.save(renameSong(song, 'V2'), { now: new Date('2026-12-01T10:01:00Z') });
    song = await store.save(renameSong(song, 'V3'), { now: new Date('2026-12-01T10:02:00Z') });
    expect(await store.versions(song.id)).toHaveLength(1);
    await store.save(renameSong(song, 'V4'), { now: new Date('2026-12-01T10:03:00Z'), note: 'Before Truly: renamed' });
    const versions = await store.versions(song.id);
    expect(versions.map((v) => v.title)).toEqual(['V3', 'V']);
    expect((await store.loadVersion(song.id, versions[0].version))?.title).toBe('V3');
  });

  it(`keeps at most ${VERSIONS_KEPT} versions`, async () => {
    let song = await store.save(createSong('Many'));
    for (let i = 0; i < VERSIONS_KEPT + 5; i++) song = await store.save(renameSong(song, `Many ${i}`), { note: 'change', now: new Date(Date.UTC(2026, 11, 1, 0, i)) });
    expect(await store.versions(song.id)).toHaveLength(VERSIONS_KEPT);
  });

  it('moves songs with recordings and versions to the Trash and back', async () => {
    const song = await store.save(createSong('T'));
    await store.save(renameSong(song, 'T'), { note: 'x' });
    await store.saveRecording({ songId: song.id, sectionId: song.sections[0].id, samples: new Float32Array([1, 2]), sampleRate: 8000, startAt: null });
    await store.trash(song.id);
    expect(await store.list()).toEqual([]);
    expect(await store.loadRecordings(song.id)).toEqual([]);
    expect((await store.listTrash()).map((t) => t.title)).toEqual(['T']);
    await store.restore(song.id);
    expect((await store.loadRecordings(song.id))[0].sampleRate).toBe(8000);
    expect(await store.versions(song.id)).toHaveLength(1);
    expect(await store.listTrash()).toEqual([]);
  });

  it('refuses odd song ids in paths', async () => {
    await expect(store.load('../../etc')).resolves.toBeUndefined();
    await expect(store.trash('../x')).rejects.toThrow();
  });
});
