import { useEffect, useRef, useState } from 'react';
import type { Note, Section, SongMeta } from '../song/model';
import { TICKS_PER_BEAT } from '../song/model';
import { GRID_OPTIONS, sectionLength, ticksPerBar } from '../song/melody';
import { parseKey } from '../music/theory';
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
    await playNotes(section.melody, meta.tempo, length, stop);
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
      </div>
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
