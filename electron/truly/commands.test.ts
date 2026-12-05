// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SongStore } from '../store';
import { runCommand, type Context, type Reply } from './commands';
import { COMMANDS } from './spec';
import { makeBackup } from '../../src/song/backup';
import { createSong } from '../../src/song/model';

let dir: string;
let ctx: Context & { notices: string[]; changedIds: string[][] };
let clock = 0;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'spark-'));
  const store = new SongStore(dir);
  await store.init();
  clock = Date.parse('2026-12-05T10:00:00Z');
  const notices: string[] = [];
  const changedIds: string[][] = [];
  ctx = {
    store,
    now: () => new Date((clock += 1000)),
    notify: (name, message) => notices.push(`${name}: ${message}`),
    changed: (ids) => changedIds.push(ids),
    notices,
    changedIds,
  };
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function run(name: string, args: Record<string, unknown> = {}): Promise<Reply & { ok: true }> {
  const reply = await runCommand(ctx, name, args);
  if (!reply.ok) throw new Error(`${name} failed: ${reply.error}`);
  return reply;
}
async function fails(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const reply = await runCommand(ctx, name, args);
  if (reply.ok) throw new Error(`${name} should have failed: ${reply.output}`);
  return reply.error;
}
async function song(title: string) {
  const list = await ctx.store.loadAll();
  return list.find((s) => s.title === title)!;
}

describe('the command list', () => {
  it('stays inside Truly\'s limits', () => {
    expect(COMMANDS.length).toBeLessThanOrEqual(30);
    expect(COMMANDS).toHaveLength(29);
    for (const c of COMMANDS) {
      expect(c.name).toMatch(/^[a-z0-9_]+$/);
      expect(['look', 'make', 'change', 'remove']).toContain(c.effect);
      expect(c.timeout_s ?? 30).toBeLessThanOrEqual(30);
    }
  });

  it('answers an unknown command plainly', async () => {
    expect(await fails('make_coffee')).toMatch(/no command called "make_coffee"/);
  });
});

describe('songs', () => {
  it('creates, lists, reads and renames a song', async () => {
    const made = await run('create_project', { title: 'Summer Rain', key: 'Gm', tempo: 92, time_signature: '6/8', genre: 'folk', shape: 'folk' });
    expect(made.output).toMatch(/Started "Summer Rain"/);
    const s = await song('Summer Rain');
    expect(s.meta).toMatchObject({ key: 'G minor', tempo: 92, timeSignature: [6, 8], genre: 'folk' });
    expect(s.form).toHaveLength(5);

    const list = await run('list_projects');
    expect(list.output).toContain('"Summer Rain"');
    expect((await run('read_project', { project: 'summer rain' })).output).toMatch(/Key: G minor/);

    await run('rename_project', { project: 'Summer Rain', new_name: 'Autumn Rain' });
    expect(await song('Autumn Rain')).toBeTruthy();
  });

  it('asks which song when two match, and changes nothing', async () => {
    await run('create_project', { title: 'Idea' });
    await run('create_project', { title: 'Idea' });
    const error = await fails('rename_project', { project: 'Idea', new_name: 'X' });
    expect(error).toMatch(/More than one song matches/);
    expect((await ctx.store.loadAll()).every((s) => s.title === 'Idea')).toBe(true);
  });

  it('says what is missing', async () => {
    expect(await fails('rename_project', { new_name: 'X' })).toMatch(/I need "project"/);
    expect(await fails('read_project', { project: 'Nope' })).toMatch(/no song called "Nope"/);
  });

  it('duplicates a song with its recordings', async () => {
    await run('create_project', { title: 'Song' });
    const s = await song('Song');
    await ctx.store.saveRecording({ songId: s.id, sectionId: s.sections[0].id, samples: new Float32Array([0.1, 0.2]), sampleRate: 16000, startAt: 0.5 });
    const out = await run('duplicate_project', { project: 'Song', new_name: 'Song B' });
    expect(out.output).toMatch(/1 recording/);
    const copy = await song('Song B');
    expect(copy.id).not.toBe(s.id);
    expect(copy.sections[0].id).not.toBe(s.sections[0].id);
    const recs = await ctx.store.loadRecordings(copy.id);
    expect(recs[0].sectionId).toBe(copy.sections[0].id);
    expect(Array.from(recs[0].samples)).toEqual([0.10000000149011612, 0.20000000298023224]);
  });

  it('moves a deleted song to the Trash and brings it back', async () => {
    await run('create_project', { title: 'Gone' });
    const id = (await song('Gone')).id;
    await run('delete_project', { project: 'Gone' });
    expect(await ctx.store.load(id)).toBeUndefined();
    expect((await run('list_projects')).output).toMatch(/no songs/);
    await run('restore_project', { project: 'gone' });
    expect((await ctx.store.load(id))?.title).toBe('Gone');
  });
});

describe('settings never move notes', () => {
  it('keeps every note on its beat when tempo, time signature or key change', async () => {
    await run('create_project', { title: 'Steady' });
    await run('add_notes', { project: 'Steady', part: 'Verse', notes: '1:1 C4 1, 1:2 D4 1, 1:3 E4 2, 2:1 G4 4' });
    const before = (await song('Steady')).sections[0].melody;
    await run('set_song_details', { project: 'Steady', tempo: 140, time_signature: '3/4', key: 'C major', genre: 'rock' });
    const after = await song('Steady');
    expect(after.sections[0].melody).toEqual(before);
    // 8 bars of 4/4 hold 16 beats of notes... the 8 beats of notes still fit in 3/4 bars.
    expect(after.sections[0].bars).toBeGreaterThanOrEqual(3);
    expect(after.meta).toMatchObject({ tempo: 140, timeSignature: [3, 4], key: 'C major', genre: 'rock' });
  });
});

describe('notes, chords and words', () => {
  beforeEach(async () => {
    await run('create_project', { title: 'Tune', key: 'C major' });
  });

  it('adds notes and reads them back in the same form', async () => {
    await run('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 E4 1, 1:2 D4 0.5, 1:2.5 C4 2' });
    const read = await run('read_part', { project: 'Tune', part: '1' });
    expect(read.output).toContain('1:1 E4 1, 1:2 D4 0.5, 1:2.5 C4 2');
  });

  it('refuses notes that overlap, adding none', async () => {
    await run('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 E4 2' });
    expect(await fails('add_notes', { project: 'Tune', part: 'Verse', notes: '1:2 D4 1, 3:1 C4 1' })).toMatch(/No notes were added/);
    expect((await song('Tune')).sections[0].melody).toHaveLength(1);
  });

  it('explains a badly written note', async () => {
    expect(await fails('add_notes', { project: 'Tune', part: 'Verse', notes: 'E4 for a bit' })).toMatch(/bar:beat pitch length/);
  });

  it('moves, checks and removes notes in a range of bars', async () => {
    await run('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 E4 1 ?, 2:1 G4 1, 3:1 C5 1' });
    await run('change_notes', { project: 'Tune', part: 'Verse', from_bar: 1, to_bar: 2, shift_semitones: -2, mark_checked: 'yes' });
    let m = (await song('Tune')).sections[0].melody;
    expect(m.map((n) => n.pitch)).toEqual([62, 65, 72]);
    expect(m.some((n) => n.unsure)).toBe(false);
    await run('change_notes', { project: 'Tune', part: 'Verse', from_bar: 3, shift_beats: 1 });
    m = (await song('Tune')).sections[0].melody;
    expect(m[2].tick).toBe(2 * 1920 + 480);
    const removed = await run('remove_notes', { project: 'Tune', part: 'Verse', from_bar: 1, to_bar: 3, pitch: 'F4' });
    expect(removed.output).toMatch(/Removed 1 note/);
    expect((await song('Tune')).sections[0].melody).toHaveLength(2);
  });

  it('sets chords only in the bars named', async () => {
    await run('set_chords', { project: 'Tune', part: 'Verse', chords: 'C | Am | F G | G7' });
    await run('set_chords', { project: 'Tune', part: 'Verse', chords: 'Dm', from_bar: 2 });
    const read = await run('read_part', { project: 'Tune', part: 'Verse' });
    expect(read.output).toContain('C | Dm | F G | G7 | - | - | - | -');
    expect(await fails('set_chords', { project: 'Tune', part: 'Verse', chords: 'Cfoo' })).toMatch(/isn't a chord/);
  });

  it('picks chords for empty bars only', async () => {
    await run('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 C4 4, 2:1 A4 4, 3:1 F4 4, 4:1 G4 4' });
    await run('set_chords', { project: 'Tune', part: 'Verse', chords: 'C' });
    const out = await run('suggest_chords', { project: 'Tune', part: 'Verse' });
    expect(out.output).toMatch(/bars 2, 3/);
    const chords = (await song('Tune')).sections[0].chords;
    expect(chords[0]).toMatchObject({ tick: 0, symbol: 'C' });
    expect(chords.length).toBe(8);
  });

  it('writes lyrics and puts the syllables on the notes', async () => {
    await run('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 C4 1, 1:2 D4 1, 1:3 E4 1' });
    const out = await run('set_lyrics', { project: 'Tune', part: 'Verse', lyrics: 'hello you' });
    expect(out.output).toMatch(/Every note got one syllable/);
    const s = (await song('Tune')).sections[0];
    expect(s.lyrics).toEqual(['hello you']);
    expect(s.melody.map((n) => n.syllable)).toEqual(['hel-', 'lo', 'you']);
    await run('set_lyrics', { project: 'Tune', part: 'Verse', lyrics: 'second line / third line', add_to_end: true });
    expect((await song('Tune')).sections[0].lyrics).toEqual(['hello you', 'second line', 'third line']);
    expect((await run('read_lyrics_and_chords', { project: 'Tune' })).output).toContain('{title: Tune}');
  });

  it('transposes notes, chords and the key', async () => {
    await run('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 C4 1' });
    await run('set_chords', { project: 'Tune', part: 'Verse', chords: 'C | Am7' });
    await run('transpose_song', { project: 'Tune', semitones: -2 });
    const s = await song('Tune');
    expect(s.meta.key).toBe('Bb major');
    expect(s.sections[0].melody[0].pitch).toBe(58);
    expect(s.sections[0].chords.map((c) => c.symbol)).toEqual(['Bb', 'Gm7']);
  });

  it('never changes a locked part', async () => {
    await run('edit_part', { project: 'Tune', part: 'Verse', locked: 'yes' });
    expect(await fails('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 C4 1' })).toMatch(/locked/);
    expect(await fails('set_lyrics', { project: 'Tune', part: 'Verse', lyrics: 'la' })).toMatch(/locked/);
    await run('edit_part', { project: 'Tune', part: 'Verse', locked: false });
    await run('add_notes', { project: 'Tune', part: 'Verse', notes: '1:1 C4 1' });
  });
});

describe('parts and song shape', () => {
  beforeEach(async () => {
    await run('create_project', { title: 'Shape' });
    await run('add_notes', { project: 'Shape', part: 'Chorus', notes: '1:1 G4 2, 1:3 A4 2, 2:1 B4 4' });
  });

  it('adds a part copying a tune, and sets the order', async () => {
    const out = await run('add_part', { project: 'Shape', type: 'verse', copy_from: 'Chorus', name: 'Verse 2', bars: 1 });
    expect(out.output).toMatch(/Verse 2/);
    const s = await song('Shape');
    const v2 = s.sections.find((p) => p.name === 'Verse 2')!;
    expect(v2.melody).toHaveLength(3);
    expect(v2.bars).toBe(2); // asked for 1 bar, grown to fit the copied tune
    await run('set_song_shape', { project: 'Shape', order: 'Verse, Chorus, Verse 2, Chorus' });
    expect((await run('read_project', { project: 'Shape' })).output).toMatch(/Verse → Chorus → Verse 2 → Chorus/);
    expect(await fails('set_song_shape', { project: 'Shape', order: 'Verse, Solo' })).toMatch(/no part called "Solo"/);
  });

  it('edits a part but will not cut off notes', async () => {
    expect(await fails('edit_part', { project: 'Shape', part: 'Chorus', bars: 1 })).toMatch(/up to bar 2/);
    await run('edit_part', { project: 'Shape', part: 'Chorus', bars: 4, new_name: 'Hook', type: 'chorus' });
    expect((await song('Shape')).sections[1]).toMatchObject({ name: 'Hook', bars: 4 });
  });

  it('fills an empty part with an idea, and removes a part', async () => {
    await run('add_part', { project: 'Shape', type: 'bridge' });
    const out = await run('fill_empty_part', { project: 'Shape', part: 'Bridge' });
    expect(out.output).toMatch(/notes/);
    expect(await fails('fill_empty_part', { project: 'Shape', part: 'Bridge' })).toMatch(/already has notes/);
    await run('remove_part', { project: 'Shape', part: 'Bridge' });
    expect((await song('Shape')).sections.map((p) => p.name)).toEqual(['Verse', 'Chorus']);
  });
});

describe('undo', () => {
  it('puts back the last change, and any saved version', async () => {
    await run('create_project', { title: 'Undo me' });
    await run('add_notes', { project: 'Undo me', part: 'Verse', notes: '1:1 C4 1' });
    await run('remove_notes', { project: 'Undo me', part: 'Verse', from_bar: 1 });
    expect((await song('Undo me')).sections[0].melody).toHaveLength(0);
    const out = await run('undo_change', { project: 'Undo me' });
    expect(out.output).toMatch(/removed notes from Verse/);
    expect((await song('Undo me')).sections[0].melody).toHaveLength(1);

    const versions = await run('list_versions', { project: 'Undo me' });
    expect(versions.output).toMatch(/version /);
    const oldest = (await ctx.store.versions((await song('Undo me')).id)).at(-1)!;
    await run('undo_change', { project: 'Undo me', version: oldest.version });
    expect((await song('Undo me')).sections[0].melody).toHaveLength(0);
  });

  it('tells how to undo every change', async () => {
    await run('create_project', { title: 'Hint' });
    expect((await run('rename_project', { project: 'Hint', new_name: 'Hint 2' })).output).toMatch(/undo_change/);
  });
});

describe('files', () => {
  it('exports lead sheets, MIDI and backups without overwriting', async () => {
    await run('create_project', { title: 'My Song' });
    await run('add_notes', { project: 'My Song', part: 'Verse', notes: '1:1 C4 1' });
    const out = path.join(dir, 'out');
    const a = await run('export_lead_sheet', { project: 'My Song', folder: out });
    const b = await run('export_lead_sheet', { project: 'My Song', folder: out });
    await run('export_lead_sheet', { project: 'My Song', folder: out, format: 'chord sheet' });
    await run('export_midi', { project: 'My Song', folder: out });
    await run('backup_project', { project: 'My Song', folder: out });
    expect(a.output).toContain('my-song.musicxml');
    expect(b.output).toContain('my-song (2).musicxml');
    expect((await readdir(out)).sort()).toEqual(['my-song (2).musicxml', 'my-song-chords.txt', 'my-song.mid', 'my-song.musicality.json', 'my-song.musicxml']);
    expect((await readFile(path.join(out, 'my-song.mid'))).subarray(0, 4).toString()).toBe('MThd');
  });

  it('imports a song file as a copy when the song is already there', async () => {
    await run('create_project', { title: 'Twin' });
    const s = await song('Twin');
    const file = path.join(dir, 'twin.musicality.json');
    await writeFile(file, JSON.stringify(s));
    const out = await run('import_project', { file });
    expect(out.output).toMatch(/Twin \(imported\)/);
    expect(await ctx.store.loadAll()).toHaveLength(2);
  });

  it('imports an "all songs" file with recordings', async () => {
    const a = createSong('From the browser');
    const file = path.join(dir, 'all.sparkcatcher-backup.json');
    await writeFile(
      file,
      makeBackup([a], [{ songId: a.id, sectionId: a.sections[0].id, samples: new Float32Array([0.5, -0.5]), sampleRate: 16000, startAt: null }]),
    );
    await run('import_project', { file });
    const recs = await ctx.store.loadRecordings(a.id);
    expect(Array.from(recs[0].samples)).toEqual([0.5, -0.5]);
  });
});

describe('voice memos', () => {
  it('starts a song from a memo and places the sung notes', async () => {
    // Four sung notes (A3, C4, E4, A3) at 120 beats per minute, half a second each.
    const rate = 16000;
    const pitches = [220, 261.63, 329.63, 220, 261.63, 329.63];
    const samples = new Float32Array(rate * 0.5 * pitches.length + rate);
    pitches.forEach((f, i) => {
      for (let t = 0; t < rate * 0.45; t++) samples[rate * 0.5 * i + t + rate / 2] = 0.5 * Math.sin((2 * Math.PI * f * t) / rate);
    });
    const memo = path.join(dir, 'memo.wav');
    await writeFile(memo, 'pretend audio');
    ctx.decodeAudio = async () => ({ samples, sampleRate: rate });
    const out = await run('create_project', { title: 'Hummed', voice_memo: memo });
    expect(out.output).toMatch(/tune_ready/);
    const s = await song('Hummed');
    expect(s.sections[0].melody.length).toBeGreaterThanOrEqual(5);
    expect(ctx.notices[0]).toMatch(/^tune_ready: Your idea "Hummed" now has/);
    expect(await ctx.store.loadRecordings(s.id)).toHaveLength(1);
  });

  it('says when the memo is missing', async () => {
    expect(await fails('create_project', { title: 'X', voice_memo: path.join(dir, 'nope.m4a') })).toMatch(/no audio file/);
  });
});
