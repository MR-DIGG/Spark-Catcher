# Spark Catcher Studio

A studio for songwriters: one screen with a workspace bar (Capture, Tune, Harmony,
Words, Arrange, Sheet), the song's parts down the left, and one or two workspaces
side by side (Split view). Workspaces open in any order. Key, tempo and time live
under Song settings in the top bar.

(Formerly Musicality. Saved data and song files keep the old `musicality` names so nothing is lost.)

A Windows PC app that helps turn a song idea (a hummed melody, a riff, a lyric) into a
written song: melody, chords, lyrics and song structure, delivered as a lead sheet
and MIDI.

Design doc: see the project's kickoff design doc. The plan is manual-first: every
part of a song can be written by hand, and audio transcription and AI suggestions
only speed that up.

## Status

**Milestone 0 (foundations)** — the app shell:

- Create, rename, open and delete songs.
- Song details: tempo, key, time signature, genre.
- Sections (verse, chorus, bridge…) and the song order, including repeats.
- Saves automatically in the browser, and can download and re-open a song file
  (`.musicality.json`) as a backup.

**Milestone 1** — writing a song by hand:

- Melody editor (piano roll): click to add notes, drag to move, drag the right edge to
  lengthen, double-click or Delete to remove, arrow keys to nudge.
- "Only notes in the key" (scale lock), sound while editing, and section playback.
- Undo and redo for every change (Ctrl+Z, Ctrl+Shift+Z).

- Type notes with the computer keyboard (piano layout, or the 8 notes of the scale
  with scale lock).
- Chords: one per bar, from a palette of the key's chords or common progressions,
  played along with the melody.
- MIDI export of the whole song, melody and chords on separate tracks.

- Play notes in from a plugged-in MIDI keyboard (Chrome, Edge, Firefox).
- Tap rhythm: tap a section's rhythm on the Space bar along with a click, then set
  each note's pitch.
- Loop one bar while editing, hearing changes on each repeat.

## The PC app

Spark Catcher Studio is a Windows program (built with Electron around the same
studio page). Download the installer, **Spark-Catcher-Studio-Setup.exe**, from the
"Spark Catcher Studio (latest)" release on GitHub; every change to `main` builds a new one.

- **Songs are files** in `Documents\Spark Catcher\Songs`, one `.musicality.json` per
  song, with `Recordings`, `Versions` (earlier versions, for undo), `Trash` and
  `Exports` folders beside them. Deleting a song moves it to the Trash; the
  library's Trash list brings it back.
- **Moving songs from the browser version:** open the old web version, press
  "Save all songs (for the PC app)", then in the PC app press "Open song file…" and
  pick the saved file. Songs and recordings come across.
- **Truly**, Ian's assistant on the same PC, can use the app. Started with
  `--truly-background`, the app shows only a tray icon and answers Truly on
  `http://127.0.0.1:7461`. It writes its connection file into
  `Documents\Claude\Projects\Truly\connections\spark_catcher_studio\` with a
  secret made on first start. The 29 commands are listed in `electron/truly/spec.ts`
  and run in `electron/truly/commands.ts`.

## Running it

You need [Node.js](https://nodejs.org/) 20 or newer.

```sh
npm install      # once, downloads the libraries
npm run dev      # starts the app at http://localhost:5173
npm test         # runs the automated tests
npm run build    # makes the publishable app in dist/
npm run desktop  # builds and opens the PC app
npm run dist:win # makes the Windows installer in release/ (on Windows)
npm run smoke:desktop  # starts the PC app like Truly does and runs some commands
```

## How the code is organised

| Folder | What lives there |
| --- | --- |
| `src/song/model.ts` | The song format: what a song, section, note and chord are, and the checks run on any song file |
| `src/song/edit.ts`, `melody.ts`, `history.ts` | Editing operations, melody editing, and undo history |
| `src/music/theory.ts`, `chords.ts`, `keyboard.ts` | Keys, scales, note names, chords, and typing notes |
| `src/song/midi.ts` | MIDI export |
| `src/audio/player.ts` | Sound, using Tone.js |
| `src/song/storage.ts` | Saving songs (files in the PC app, the browser's storage otherwise) |
| `src/desktop.ts` | The page's bridge to the PC app |
| `electron/` | The PC app: window, tray, song folder (`store.ts`) and the Truly connection (`truly/`) |
| `src/song/file.ts` | Downloading and opening song files |
| `src/components/` | The screens you see |

Time in a song is stored in ticks (480 per beat) rather than seconds, so changing the
tempo never moves a note.
