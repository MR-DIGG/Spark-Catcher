import { useEffect, useRef, useState } from 'react';
import type { Note, Section, SongMeta } from '../song/model';
import { TICKS_PER_BEAT } from '../song/model';
import { addNote, fitNote, GRID_OPTIONS, sectionLength, ticksPerBar } from '../song/melody';
import { parseKey } from '../music/theory';
import { chordPitches } from '../music/chords';
import { OCTAVE_DOWN_KEY, OCTAVE_UP_KEY, pitchForKey } from '../music/keyboard';
import { playNotes, previewPitch, stopPlayback } from '../audio/player';
import { PianoRoll } from './PianoRoll';

const NOTE_LENGTHS = [
  { label: 'Sixteenth', ticks: TICKS_PER_BEAT / 4 },
  { label: 'Eighth', ticks: TICKS_PER_BEAT / 2 },
  { label: 'Quarter', ticks: TICKS_PER_BEAT },
  { label: 'Half', ticks: TICKS_PER_BEAT * 2 },
  { label: 'Whole', ticks: TICKS_PER_BEAT * 4 },
];

/** Melody editing for one section: toolbar, playback and the piano roll. */
export function MelodyEditor({
  section,
  meta,
  onChangeNotes,
}: {
  section: Section;
  meta: SongMeta;
  onChangeNotes: (notes: Note[]) => void;
}) {
  const [grid, setGrid] = useState<number>(TICKS_PER_BEAT / 4);
  const [noteLength, setNoteLength] = useState<number>(TICKS_PER_BEAT);
  const [scaleLock, setScaleLock] = useState(true);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [octave, setOctave] = useState(4);
  const frame = useRef<number | null>(null);

  const musicKey = parseKey(meta.key);
  const length = sectionLength(section, meta);
  const beatTicks = Math.round(TICKS_PER_BEAT * (4 / meta.timeSignature[1]));

  function stop() {
    stopPlayback();
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setPlayhead(null);
  }

  async function play() {
    stop();
    const ticksPerSecond = (meta.tempo / 60) * TICKS_PER_BEAT;
    const chordNotes = section.chords.flatMap((c) =>
      chordPitches(c.symbol).map((pitch) => ({ tick: c.tick, dur: c.dur, pitch, velocity: 0.35 })),
    );
    await playNotes([...section.melody, ...chordNotes], meta.tempo, length, stop);
    const started = performance.now();
    const step = () => {
      const tick = ((performance.now() - started) / 1000) * ticksPerSecond;
      if (tick >= length) return;
      setPlayhead(tick);
      frame.current = requestAnimationFrame(step);
    };
    step();
  }

  // Stop sound when leaving the section or the editor.
  useEffect(() => stop, [section.id]);

  // Typing notes: each note key adds a note at the cursor and moves the cursor on.
  useEffect(() => {
    if (!typing) return;
    function onKey(e: globalThis.KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === OCTAVE_DOWN_KEY || key === OCTAVE_UP_KEY) {
        setOctave((o) => Math.min(7, Math.max(1, o + (key === OCTAVE_UP_KEY ? 1 : -1))));
      } else if (key === ' ') {
        setCursor((c) => Math.min(length - grid, c + noteLength));
      } else if (key === 'arrowleft' || key === 'arrowright') {
        setCursor((c) => Math.min(length - grid, Math.max(0, c + (key === 'arrowleft' ? -grid : grid))));
      } else {
        const pitch = pitchForKey(key, octave, musicKey, scaleLock);
        if (pitch === null || cursor >= length) return;
        const note = fitNote({ tick: cursor, dur: noteLength, pitch }, length, grid);
        onChangeNotes(addNote(section.melody, note).notes);
        void previewPitch(pitch);
        setCursor(Math.min(length, note.tick + note.dur));
      }
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <section className="panel" aria-labelledby="melody-heading">
      <h2 id="melody-heading">Melody: {section.name}</h2>
      <div className="toolbar">
        {playhead === null ? (
          <button className="primary" onClick={play}>
            ▶ Play
          </button>
        ) : (
          <button className="primary" onClick={stop}>
            ■ Stop
          </button>
        )}
        <label className="inline">
          Snap to
          <select value={grid} onChange={(e) => setGrid(Number(e.target.value))}>
            {GRID_OPTIONS.map((g) => (
              <option key={g.ticks} value={g.ticks}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
        <label className="inline">
          New note length
          <select value={noteLength} onChange={(e) => setNoteLength(Number(e.target.value))}>
            {NOTE_LENGTHS.map((n) => (
              <option key={n.ticks} value={n.ticks}>
                {n.label}
              </option>
            ))}
          </select>
        </label>
        <label className="inline" title={musicKey ? '' : 'Choose a key in Song details first'}>
          <input
            type="checkbox"
            checked={scaleLock && musicKey !== null}
            disabled={musicKey === null}
            onChange={(e) => setScaleLock(e.target.checked)}
          />
          Only notes in the key
        </label>
        <button aria-pressed={typing} className={typing ? 'primary' : ''} onClick={() => setTyping(!typing)}>
          ⌨ Type notes
        </button>
      </div>
      {typing && (
        <p className="typing-help">
          {scaleLock && musicKey
            ? 'Keys A S D F G H J K play the 8 notes of the scale (do re mi fa so la ti do).'
            : 'Keys A to K play the white piano keys from C; W E T Y U play the black keys.'}{' '}
          Space leaves a gap, ← → move the cursor, Z and X change octave (now {octave}). Click in the piano
          roll to move the cursor.
        </p>
      )}
      {musicKey === null && (
        <p className="muted hint">Tip: choose a key in Song details to show only the notes that fit it.</p>
      )}
      <PianoRoll
        notes={section.melody}
        lengthTicks={length}
        ticksPerBar={ticksPerBar(meta)}
        beatTicks={beatTicks}
        grid={grid}
        noteLength={noteLength}
        musicKey={musicKey}
        scaleLock={scaleLock}
        playheadTick={playhead}
        cursorTick={typing ? cursor : null}
        onCursor={typing ? setCursor : undefined}
        onCommit={onChangeNotes}
        onPreview={(p) => void previewPitch(p)}
      />
      <p className="muted hint">
        Click to add a note. Drag to move it, drag its right edge to change its length. Double-click or press
        Delete to remove it. Click a key on the left to hear it.
      </p>
    </section>
  );
}
