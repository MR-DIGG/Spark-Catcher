# Musicality

A browser app that helps turn a song idea (a hummed melody, a riff, a lyric) into a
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

Next is **Milestone 1**: the manual melody, chord and lyric editors.

## Running it

You need [Node.js](https://nodejs.org/) 20 or newer.

```sh
npm install      # once, downloads the libraries
npm run dev      # starts the app at http://localhost:5173
npm test         # runs the automated tests
npm run build    # makes the publishable app in dist/
```

## How the code is organised

| Folder | What lives there |
| --- | --- |
| `src/song/model.ts` | The song format: what a song, section, note and chord are, and the checks run on any song file |
| `src/song/edit.ts` | Editing operations (add a section, reorder the song…) |
| `src/song/storage.ts` | Saving songs in the browser |
| `src/song/file.ts` | Downloading and opening song files |
| `src/components/` | The screens you see |

Time in a song is stored in ticks (480 per beat) rather than seconds, so changing the
tempo never moves a note.
