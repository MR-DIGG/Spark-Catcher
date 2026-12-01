import { describe, expect, it } from 'vitest';
import { createSong, parseSong, SCHEMA_VERSION, SongFormatError } from './model';

describe('createSong', () => {
  it('starts with a verse and a chorus in the song order', () => {
    const song = createSong('Hello', new Date('2026-12-01T00:00:00Z'));
    expect(song.title).toBe('Hello');
    expect(song.schemaVersion).toBe(SCHEMA_VERSION);
    expect(song.sections.map((s) => s.type)).toEqual(['verse', 'chorus']);
    expect(song.form).toEqual(song.sections.map((s) => s.id));
    expect(song.createdAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('gives every song a different id', () => {
    expect(createSong().id).not.toBe(createSong().id);
  });
});

describe('parseSong', () => {
  it('accepts a song it created', () => {
    const song = createSong();
    expect(parseSong(JSON.parse(JSON.stringify(song)))).toEqual(song);
  });

  it('keeps notes, chords and lyrics', () => {
    const song = createSong();
    song.sections[0].melody = [{ tick: 0, dur: 480, pitch: 69, syllable: 'Hold' }];
    song.sections[0].chords = [{ tick: 0, dur: 1920, symbol: 'Am' }];
    song.sections[0].lyrics = ['Hold on'];
    expect(parseSong(JSON.parse(JSON.stringify(song)))).toEqual(song);
  });

  it.each([
    ['not an object', 42, /"song" should be an object/],
    ['a missing title', { ...createSong(), title: undefined }, /"title" should be text/],
    ['a pitch out of range', withNote({ tick: 0, dur: 10, pitch: 200 }), /pitch" should be a whole number/],
    ['a zero-length note', withNote({ tick: 0, dur: 0, pitch: 60 }), /dur" should be/],
    ['an unknown section type', withType('solo'), /type" should be one of/],
    ['a song order pointing at nothing', { ...createSong(), form: ['missing'] }, /form\[0\]/],
    ['a silly tempo', withTempo(5000), /meta.tempo/],
  ])('rejects %s', (_label, data, message) => {
    expect(() => parseSong(data)).toThrowError(SongFormatError);
    expect(() => parseSong(data)).toThrowError(message);
  });

  it('explains when a file comes from a newer version', () => {
    const data = { ...createSong(), schemaVersion: SCHEMA_VERSION + 1 };
    expect(() => parseSong(data)).toThrowError(/newer version/);
  });
});

function withNote(note: unknown) {
  const song = createSong();
  return { ...song, sections: [{ ...song.sections[0], melody: [note] }, song.sections[1]] };
}
function withType(type: string) {
  const song = createSong();
  return { ...song, sections: [{ ...song.sections[0], type }, song.sections[1]] };
}
function withTempo(tempo: number) {
  const song = createSong();
  return { ...song, meta: { ...song.meta, tempo } };
}
