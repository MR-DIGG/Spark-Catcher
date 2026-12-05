/**
 * The commands Truly may use, as listed in the connection file Truly reads.
 * One list feeds both the connection file and the command runner, so the
 * two can't drift apart.
 */
export type Effect = 'look' | 'make' | 'change' | 'remove';
export type ArgType = 'text' | 'number' | 'yes_no';

export interface ArgSpec {
  type: ArgType;
  required: boolean;
  help: string;
}

export interface CommandSpec {
  name: string;
  description: string;
  effect: Effect;
  timeout_s?: number;
  args: Record<string, ArgSpec>;
}

const req = (type: ArgType, help: string): ArgSpec => ({ type, required: true, help });
const opt = (type: ArgType, help: string): ArgSpec => ({ type, required: false, help });

const project = req('text', "the song's title (or its id)");
const part = req('text', 'the part\'s name, like "Verse 1", or its number in the parts list');
const folder = opt('text', 'full path of the folder to save in (default Documents/Spark Catcher/Exports)');
const SHAPES = 'pop, pop with pre-chorus, rock, folk or classic';
const TYPES = 'intro, verse, prechorus, chorus, bridge, outro or other';

export const COMMANDS: CommandSpec[] = [
  // ---- look
  {
    name: 'list_projects',
    description: "Lists Ian's songs, newest first, with dates, key and how far along each is.",
    effect: 'look',
    args: { search: opt('text', 'words to find in song titles or lyrics'), how_many: opt('number', 'how many songs to list (default 20)') },
  },
  {
    name: 'read_project',
    description: "Gives a song's overview: title, key, tempo, time signature, genre, its parts and the song shape.",
    effect: 'look',
    args: { project },
  },
  {
    name: 'read_part',
    description: 'Gives one part of a song in full: tune notes, chords bar by bar, and lyric lines.',
    effect: 'look',
    args: { project, part },
  },
  {
    name: 'read_lyrics_and_chords',
    description: 'Gives the whole song as a chord sheet: lyrics with chords above, in song order.',
    effect: 'look',
    args: { project },
  },
  {
    name: 'list_versions',
    description: "Lists a song's saved earlier versions, with the time and what changed.",
    effect: 'look',
    args: { project, how_many: opt('number', 'how many versions to list (default 10)') },
  },
  {
    name: 'open_in_studio',
    description: 'Opens the Spark Catcher Studio window on a song so Ian can see it. Changes nothing.',
    effect: 'look',
    timeout_s: 10,
    args: { project, workspace: opt('text', 'capture, tune, harmony, words, arrange or sheet') },
  },
  // ---- make
  {
    name: 'create_project',
    description: 'Starts a new song. With a voice memo, also turns the recording into tune notes.',
    effect: 'make',
    timeout_s: 10,
    args: {
      title: req('text', "the new song's title"),
      key: opt('text', 'like "G major" or "E minor"'),
      tempo: opt('number', 'beats per minute, 20 to 400'),
      time_signature: opt('text', 'like "4/4" or "6/8"'),
      genre: opt('text', 'pop, rock or folk'),
      shape: opt('text', SHAPES),
      voice_memo: opt('text', 'full path of an audio file to turn into tune notes'),
    },
  },
  {
    name: 'duplicate_project',
    description: 'Makes a full copy of a song, recordings included.',
    effect: 'make',
    args: { project, new_name: opt('text', 'the copy\'s title (default: the title plus "(copy)")') },
  },
  {
    name: 'export_lead_sheet',
    description: "Saves the song's lead sheet as a file: sheet music (MusicXML) or a chord sheet (text).",
    effect: 'make',
    args: { project, format: opt('text', '"sheet music" (default) or "chord sheet"'), folder },
  },
  {
    name: 'export_midi',
    description: 'Saves the song as a MIDI file with the tune, chords and backing parts.',
    effect: 'make',
    args: { project, folder },
  },
  {
    name: 'backup_project',
    description: 'Saves a complete copy of a song as a Spark Catcher song file.',
    effect: 'make',
    args: { project, folder },
  },
  {
    name: 'import_project',
    description: 'Brings in a Spark Catcher song file as a new song (as a copy if it is already there).',
    effect: 'make',
    args: { file: req('text', "the song file's full path") },
  },
  {
    name: 'restore_project',
    description: "Brings a deleted song back from Spark Catcher's Trash.",
    effect: 'make',
    args: { project: req('text', "the deleted song's title (or its id)") },
  },
  // ---- change
  {
    name: 'rename_project',
    description: 'Renames a song.',
    effect: 'change',
    args: { project, new_name: req('text', 'the new title') },
  },
  {
    name: 'set_song_details',
    description: "Sets a song's key, tempo, time signature or genre. Never moves any notes.",
    effect: 'change',
    args: {
      project,
      key: opt('text', 'like "G major" or "E minor"'),
      tempo: opt('number', 'beats per minute, 20 to 400'),
      time_signature: opt('text', 'like "3/4" or "6/8"'),
      genre: opt('text', 'pop, rock or folk'),
    },
  },
  {
    name: 'edit_part',
    description: 'Renames a part, changes its type or length in bars, or locks or unlocks it.',
    effect: 'change',
    args: {
      project,
      part,
      new_name: opt('text', "the part's new name"),
      type: opt('text', TYPES),
      bars: opt('number', "the part's new length in bars"),
      locked: opt('yes_no', 'yes locks the part against changes, no unlocks it'),
    },
  },
  {
    name: 'add_part',
    description: 'Adds a part to a song and puts it at the end of the song shape.',
    effect: 'change',
    args: {
      project,
      type: req('text', TYPES),
      name: opt('text', 'the part\'s name (default like "Verse 2")'),
      bars: opt('number', 'length in bars (default 8)'),
      copy_from: opt('text', 'a part whose tune and chords to copy'),
    },
  },
  {
    name: 'set_song_shape',
    description: "Sets the order a song's parts are played in, from a list or a ready-made shape.",
    effect: 'change',
    args: {
      project,
      order: opt('text', 'part names in order, like "Verse 1, Chorus, Verse 2, Chorus"'),
      shape: opt('text', SHAPES),
    },
  },
  {
    name: 'add_notes',
    description: 'Adds tune notes to a part. Adds none if any would overlap notes already there.',
    effect: 'change',
    args: {
      project,
      part,
      notes: req('text', 'notes as bar:beat pitch length, like "1:1 E4 1, 1:2 D4 0.5" (C4 is middle C, length in beats)'),
    },
  },
  {
    name: 'change_notes',
    description: "Moves a part's notes in a range of bars earlier, later, up or down, or marks them checked.",
    effect: 'change',
    args: {
      project,
      part,
      from_bar: req('number', 'first bar to change'),
      to_bar: opt('number', 'last bar to change (default: same as from_bar)'),
      shift_beats: opt('number', 'beats to move later (negative = earlier)'),
      shift_semitones: opt('number', 'semitones to move up (negative = down)'),
      mark_checked: opt('yes_no', 'yes marks the notes as checked (no longer unsure)'),
    },
  },
  {
    name: 'transpose_song',
    description: 'Moves every note and chord of a song up or down and updates the key name.',
    effect: 'change',
    args: { project, semitones: req('number', 'how many semitones up (negative = down)') },
  },
  {
    name: 'set_chords',
    description: 'Writes chords into a part bar by bar. Only the bars named are replaced.',
    effect: 'change',
    args: {
      project,
      part,
      chords: req('text', 'one bar at a time split by |, like "C | Am | F G | G7"'),
      from_bar: opt('number', 'bar the first chord goes in (default 1)'),
    },
  },
  {
    name: 'suggest_chords',
    description: "Lets the app pick chords that fit a part's tune. By default only fills bars with no chord.",
    effect: 'change',
    args: { project, part, fill_only_empty: opt('yes_no', 'no also replaces chords already there (default yes)') },
  },
  {
    name: 'set_lyrics',
    description: "Writes a part's lyric lines and matches the words to the tune.",
    effect: 'change',
    args: {
      project,
      part,
      lyrics: req('text', 'the lines, split by new lines or " / "'),
      add_to_end: opt('yes_no', 'yes adds the lines after the existing ones (default: replace them)'),
    },
  },
  {
    name: 'fill_empty_part',
    description: "Writes a starting tune and chords for an empty part, built from the song's other parts.",
    effect: 'change',
    args: { project, part, idea: opt('number', 'try 2, 3 and so on for different ideas (default 1)') },
  },
  {
    name: 'undo_change',
    description: 'Puts a song back the way it was before its last change, or to a saved version.',
    effect: 'change',
    args: { project, version: opt('text', 'a version from list_versions (default: before the last change)') },
  },
  // ---- remove
  {
    name: 'remove_notes',
    description: 'Removes tune notes from a range of bars of a part, or only notes of one pitch.',
    effect: 'remove',
    args: {
      project,
      part,
      from_bar: req('number', 'first bar to clear'),
      to_bar: opt('number', 'last bar to clear (default: same as from_bar)'),
      pitch: opt('text', 'only remove this pitch, like "F#4"'),
    },
  },
  {
    name: 'remove_part',
    description: 'Removes a part from a song and from every place in the song shape.',
    effect: 'remove',
    args: { project, part },
  },
  {
    name: 'delete_project',
    description: "Moves a song and its recordings to Spark Catcher's Trash, where it can be brought back.",
    effect: 'remove',
    args: { project },
  },
];

export const NOTICES = [
  { name: 'tune_ready', description: 'A voice memo Truly gave to create_project has been turned into tune notes.' },
  { name: 'idea_caught', description: 'Ian recorded a new song idea in the studio himself.' },
];
