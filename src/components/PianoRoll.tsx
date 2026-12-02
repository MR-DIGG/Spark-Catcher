import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Chord, Note } from '../song/model';
import { chordAt, noteFit } from '../music/harmony';
import type { TracePoint } from '../song/transcribe';
import {
  addNote,
  deleteNote,
  fitNote,
  HIGHEST_PITCH,
  LOWEST_PITCH,
  snapDown,
  snapNearest,
  sortNotes,
} from '../song/melody';
import { isBlackKey, isInScale, pitchName, type Key } from '../music/theory';

export const ROW_HEIGHT = 16;
export const KEYS_WIDTH = 52;
/** Horizontal zoom: 48 pixels per beat. */
export const PX_PER_TICK = 0.1;
const RESIZE_HANDLE_PX = 6;

export interface PianoRollProps {
  notes: Note[];
  lengthTicks: number;
  ticksPerBar: number;
  beatTicks: number;
  grid: number;
  noteLength: number;
  musicKey: Key | null;
  scaleLock: boolean;
  /** Where playback is, in ticks, or null when stopped. */
  playheadTick: number | null;
  /** Where typed notes go, in ticks, or null when not typing notes. */
  cursorTick?: number | null;
  /** When set, clicking empty space moves the typing cursor instead of adding a note. */
  onCursor?: (tick: number) => void;
  /** Called once per finished edit (not on every mouse movement), so undo works per edit. */
  onCommit: (notes: Note[]) => void;
  onPreview: (pitch: number) => void;
  /** The pitch that was sung, drawn as a line behind the notes to trace over. */
  trace?: TracePoint[] | null;
  /** The section's chords. Notes are then marked as fitting, passing or clashing with them. */
  chords?: Chord[];
  /** Horizontal zoom in pixels per tick; defaults to PX_PER_TICK. */
  pxPerTick?: number;
  /**
   * What a left click does: place notes (default), select and move them,
   * erase them, or pan the view. The middle button always pans.
   */
  tool?: RollTool;
  /** Fill the height of the parent instead of a fixed-height box. */
  fill?: boolean;
}

export type RollTool = 'place' | 'select' | 'erase' | 'pan';

interface Drag {
  mode: 'move' | 'resize';
  index: number;
  original: Note;
  startX: number;
  startY: number;
  lastPitch: number;
  /** True for a note created by this same click: committing it is the edit. */
  created: boolean;
  moved: boolean;
}

/** A note the user has moved or checked is no longer marked unsure. */
function confirmed(note: Note): Note {
  if (!note.unsure) return note;
  const { unsure: _unsure, ...rest } = note;
  return rest;
}

/**
 * Turns the sung pitch line into SVG path data. The line breaks where nothing
 * was sung. `yFor` gives the height of a (fractional) pitch, or null when it
 * is off the roll.
 */
export function tracePath(
  trace: TracePoint[],
  lengthTicks: number,
  yFor: (pitch: number) => number | null,
  pxPerTick = PX_PER_TICK,
): string {
  let d = '';
  let drawing = false;
  let lastY = 0;
  for (const p of trace) {
    const y = p.pitch === null || p.tick < 0 || p.tick > lengthTicks ? null : yFor(p.pitch);
    // A jump of more than about two rows is a new phrase, not a slide: start a new line.
    if (y === null || (drawing && Math.abs(y - lastY) > ROW_HEIGHT * 2.5)) drawing = false;
    if (y === null) continue;
    d += `${drawing ? 'L' : 'M'}${(p.tick * pxPerTick).toFixed(1)} ${y.toFixed(1)}`;
    drawing = true;
    lastY = y;
  }
  return d;
}

/**
 * The piano roll: time runs left to right, pitch bottom to top.
 * Click an empty spot to add a note, drag a note to move it, drag its right
 * edge to change its length, double-click or press Delete to remove it.
 */

export function PianoRoll(props: PianoRollProps) {
  const { notes, lengthTicks, ticksPerBar, beatTicks, grid, noteLength, musicKey, scaleLock } = props;
  const PX = props.pxPerTick ?? PX_PER_TICK;
  const [draft, setDraft] = useState<Note[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** How far the roll is scrolled sideways, so the piano keys can stay pinned on the left. */
  const [scrollX, setScrollX] = useState(0);
  /** A middle-button drag that pans the view. */
  const pan = useRef<{ x: number; y: number; left: number; top: number; id: number } | null>(null);

  const tool = props.tool ?? 'place';

  function onPanStart(e: PointerEvent<HTMLDivElement>) {
    if (!(e.button === 1 || (e.button === 0 && tool === 'pan'))) return;
    // Clicking a piano key still plays it with the hand tool.
    if (e.button === 0 && (e.target as Element).classList?.contains('key')) return;
    const el = scrollRef.current;
    if (!el) return;
    // Middle button drags the view; it never adds or moves notes.
    e.preventDefault();
    e.stopPropagation();
    pan.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, id: e.pointerId };
    el.setPointerCapture?.(e.pointerId);
  }
  function onPanMove(e: PointerEvent<HTMLDivElement>) {
    const p = pan.current;
    const el = scrollRef.current;
    if (!p || !el || e.pointerId !== p.id) return;
    e.stopPropagation();
    el.scrollLeft = p.left - (e.clientX - p.x);
    el.scrollTop = p.top - (e.clientY - p.y);
  }
  function onPanEnd(e: PointerEvent<HTMLDivElement>) {
    if (!pan.current || e.pointerId !== pan.current.id) return;
    e.stopPropagation();
    pan.current = null;
  }

  const shown = draft ?? notes;
  const locked = scaleLock && musicKey !== null;

  // Rows from highest to lowest pitch; with scale lock only in-key pitches.
  const rows = useMemo(() => {
    const out: number[] = [];
    for (let p = HIGHEST_PITCH; p >= LOWEST_PITCH; p--) {
      if (!locked || isInScale(p, musicKey!)) out.push(p);
    }
    return out;
  }, [locked, musicKey]);

  /** Row index for a pitch; an out-of-key pitch sits on the nearest row below it. */
  const rowOf = (pitch: number) => {
    const i = rows.findIndex((p) => p <= pitch);
    return i === -1 ? rows.length - 1 : i;
  };

  // Start scrolled to the notes, or to around middle C for an empty section.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const pitches = notes.map((n) => n.pitch);
    const centre = pitches.length ? (Math.max(...pitches) + Math.min(...pitches)) / 2 : 67;
    el.scrollTop = Math.max(0, rowOf(centre) * ROW_HEIGHT - el.clientHeight / 2);
    // Only when the row layout changes, not on every edit.
  }, [rows]);

  // Drop the selection if its note disappears (for example after undo).
  useEffect(() => {
    if (selected !== null && selected >= notes.length) setSelected(null);
  }, [notes, selected]);

  const width = lengthTicks * PX;
  const height = rows.length * ROW_HEIGHT;

  /** Height of the middle of a row for a fractional pitch, between the rows around it. */
  const yForPitch = (pitch: number): number | null => {
    if (pitch > rows[0] || pitch < rows[rows.length - 1]) return null;
    const i = rowOf(pitch);
    if (rows[i] === pitch || i === 0) return (i + 0.5) * ROW_HEIGHT;
    const above = rows[i - 1];
    const frac = (above - pitch) / (above - rows[i]);
    return (i - 1 + frac + 0.5) * ROW_HEIGHT;
  };
  const traceD = useMemo(
    () => (props.trace ? tracePath(props.trace, lengthTicks, yForPitch, PX) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.trace, rows, lengthTicks, PX],
  );

  function pointFromEvent(e: PointerEvent) {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left - KEYS_WIDTH, y: e.clientY - rect.top };
  }

  function pitchAtY(y: number): number {
    return rows[Math.min(rows.length - 1, Math.max(0, Math.floor(y / ROW_HEIGHT)))];
  }

  function startDrag(e: PointerEvent, d: Omit<Drag, 'startX' | 'startY' | 'moved'>, list: Note[]) {
    svgRef.current?.setPointerCapture?.(e.pointerId);
    drag.current = { ...d, startX: e.clientX, startY: e.clientY, moved: false };
    setDraft(list);
    setSelected(d.index);
  }

  function onGridPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    // Only the place tool adds notes; elsewhere a click on empty space clears the selection.
    if (tool !== 'place' && !props.onCursor) {
      setSelected(null);
      return;
    }
    const { x, y } = pointFromEvent(e);
    if (x < 0 || y < 0 || y >= height) return;
    const tick = snapDown(x / PX, grid);
    if (props.onCursor) {
      props.onCursor(Math.min(tick, lengthTicks - grid));
      return;
    }
    const note = fitNote({ tick, dur: noteLength, pitch: pitchAtY(y) }, lengthTicks, grid);
    const result = addNote(notes, note);
    props.onPreview(note.pitch);
    startDrag(e, { mode: 'move', index: result.index, original: note, lastPitch: note.pitch, created: true }, result.notes);
  }

  function onNotePointerDown(e: PointerEvent, index: number) {
    if (e.button !== 0 || tool === 'pan') return;
    e.stopPropagation();
    if (tool === 'erase') {
      remove(index);
      return;
    }
    const note = notes[index];
    const noteEndX = (note.tick + note.dur) * PX;
    const mode = noteEndX - pointFromEvent(e).x <= RESIZE_HANDLE_PX ? 'resize' : 'move';
    if (mode === 'move') props.onPreview(note.pitch);
    startDrag(e, { mode, index, original: note, lastPitch: note.pitch, created: false }, notes);
  }

  function onPointerMove(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / PX;
    const dy = e.clientY - d.startY;
    if (Math.abs(e.clientX - d.startX) > 2 || Math.abs(dy) > 2) d.moved = true;
    let next: Note;
    if (d.mode === 'resize') {
      next = { ...d.original, dur: Math.max(grid, snapNearest(d.original.dur + dx, grid)) };
    } else {
      const row = Math.min(rows.length - 1, Math.max(0, rowOf(d.original.pitch) + Math.round(dy / ROW_HEIGHT)));
      next = { ...d.original, tick: d.original.tick + snapNearest(dx, grid), pitch: rows[row] };
      if (row === rowOf(d.original.pitch)) next.pitch = d.original.pitch;
    }
    next = fitNote(next, lengthTicks, grid);
    if (next.pitch !== d.lastPitch) {
      d.lastPitch = next.pitch;
      props.onPreview(next.pitch);
    }
    setDraft((cur) => (cur ?? notes).map((n, i) => (i === d.index ? next : n)));
  }

  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (!d || !draft) {
      setDraft(null);
      return;
    }
    if (d.created || d.moved) {
      // Dropping a note exactly onto another replaces that other note.
      const result = addNote(
        draft.filter((_, i) => i !== d.index),
        confirmed(draft[d.index]),
      );
      props.onCommit(result.notes);
      setSelected(result.index);
    }
    setDraft(null);
  }

  function remove(index: number) {
    props.onCommit(deleteNote(notes, index));
    setSelected(null);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (selected === null || selected >= notes.length) return;
    const note = notes[selected];
    let next: Note | null = null;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(selected);
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const row = rowOf(note.pitch) + (e.key === 'ArrowUp' ? -1 : 1);
      if (row < 0 || row >= rows.length) return;
      next = { ...note, pitch: rows[row] };
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      next = { ...note, tick: note.tick + (e.key === 'ArrowLeft' ? -grid : grid) };
    } else if (e.key === 'Enter' && note.unsure) {
      // Enter marks a note the app was unsure about as checked.
      next = { ...note };
    } else if (e.key === 'Escape') {
      setSelected(null);
      return;
    }
    if (!next) return;
    e.preventDefault();
    next = confirmed(fitNote(next, lengthTicks, grid));
    if (next.pitch !== note.pitch) props.onPreview(next.pitch);
    const list = sortNotes(notes.map((n, i) => (i === selected ? next! : n)));
    props.onCommit(list);
    setSelected(list.indexOf(next));
  }

  // Grid lines: every grid step, stronger on beats, strongest on bars.
  const lines = [];
  for (let t = 0; t <= lengthTicks; t += grid) {
    const kind = t % ticksPerBar === 0 ? 'bar' : t % beatTicks === 0 ? 'beat' : 'sub';
    lines.push(<line key={t} className={`grid-${kind}`} x1={t * PX} x2={t * PX} y1={0} y2={height} />);
  }
  const barLabels = [];
  for (let t = 0, b = 1; t < lengthTicks; t += ticksPerBar, b++) {
    barLabels.push(
      <text key={t} className="bar-label" x={t * PX + 4} y={11}>
        {b}
      </text>,
    );
  }

  const flats = musicKey?.flats ?? false;

  return (
    <div
      className={`piano-roll tool-${tool}${props.fill ? ' fill' : ''}`}
      ref={scrollRef}
      onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}
      onPointerDownCapture={onPanStart}
      onPointerMoveCapture={onPanMove}
      onPointerUpCapture={onPanEnd}
      onPointerCancelCapture={onPanEnd}
      // Stops the browser's own middle-click autoscroll, which would fight the drag.
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => e.preventDefault()}
    >
      <svg
        ref={svgRef}
        width={KEYS_WIDTH + width}
        height={height}
        tabIndex={0}
        role="application"
        aria-label="Piano roll. Click to add a note; drag to move; drag the right edge to lengthen; Delete removes the selected note; arrow keys move it."
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        <g transform={`translate(${KEYS_WIDTH},0)`}>
          <g onPointerDown={onGridPointerDown}>
            {rows.map((p, i) => (
              <rect
                key={p}
                className={isBlackKey(p) && !locked ? 'row dark' : p % 12 === musicKey?.tonic ? 'row tonic' : 'row'}
                x={0}
                y={i * ROW_HEIGHT}
                width={width}
                height={ROW_HEIGHT}
              />
            ))}
            {lines}
          </g>
          {barLabels}
          {shown.map((n, i) => {
            const chord = props.chords ? chordAt(props.chords, n.tick) : null;
            const fit = chord ? noteFit(n, chord.symbol, musicKey, beatTicks) : null;
            // With a chord, the chord decides; without one, notes outside the key are marked.
            const outOfKey = chord ? false : musicKey !== null && !isInScale(n.pitch, musicKey);
            const fitLabel =
              fit === 'clash' ? ` (clashes with ${chord!.symbol})` : fit === 'passing' ? ` (passing note over ${chord!.symbol})` : '';
            return (
              <g key={i}>
                <rect
                  className={`note${i === selected ? ' selected' : ''}${outOfKey ? ' out-of-key' : ''}${n.unsure ? ' unsure' : ''}${fit && fit !== 'chord' ? ` fit-${fit}` : ''}`}
                  x={n.tick * PX + 0.5}
                  y={rowOf(n.pitch) * ROW_HEIGHT + 1}
                  width={Math.max(4, n.dur * PX - 1)}
                  height={ROW_HEIGHT - 2}
                  rx={3}
                  aria-label={`Note ${pitchName(n.pitch, flats)}${outOfKey ? ' (out of key)' : ''}${fitLabel}${n.unsure ? ' (unsure)' : ''}`}
                  onPointerDown={(e) => onNotePointerDown(e, i)}
                  onPointerEnter={(e) => {
                    // The eraser also removes notes it is dragged across.
                    if (tool === 'erase' && e.buttons === 1) remove(i);
                  }}
                  onDoubleClick={() => remove(i)}
                />
                {n.syllable && (
                  <text className="syllable" x={n.tick * PX + 3} y={rowOf(n.pitch) * ROW_HEIGHT + 12}>
                    {n.syllable}
                  </text>
                )}
              </g>
            );
          })}
          {traceD && <path className="trace" d={traceD} aria-hidden="true" />}
          {props.cursorTick != null && (
            <line
              className="cursor"
              x1={props.cursorTick * PX}
              x2={props.cursorTick * PX}
              y1={0}
              y2={height}
            />
          )}
          {props.playheadTick !== null && (
            <line
              className="playhead"
              x1={props.playheadTick * PX}
              x2={props.playheadTick * PX}
              y1={0}
              y2={height}
            />
          )}
        </g>
        {/* Drawn last, so the keys sit on top of the notes, and moved with the scroll so they stay on the left. */}
        <g className="keys" transform={`translate(${scrollX},0)`}>
          {rows.map((p, i) => (
            <g key={p}>
              <rect
                className={isBlackKey(p) ? 'key black' : 'key white'}
                x={0}
                y={i * ROW_HEIGHT}
                width={KEYS_WIDTH}
                height={ROW_HEIGHT}
                onPointerDown={() => props.onPreview(p)}
              />
              {(p % 12 === 0 || locked) && (
                <text className="key-label" x={KEYS_WIDTH - 6} y={i * ROW_HEIGHT + 12}>
                  {pitchName(p, flats)}
                </text>
              )}
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
