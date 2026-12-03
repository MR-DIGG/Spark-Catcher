import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Chord, Note } from '../song/model';
import { chordAt, noteFit } from '../music/harmony';
import type { TracePoint } from '../song/transcribe';
import {
  addNote,
  fitNote,
  HIGHEST_PITCH,
  LOWEST_PITCH,
  snapDown,
  snapNearest,
  snapNotesToGrid,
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
  /** Where the part ends, when the roll shows spare room after it; the room after it is shaded. */
  endTick?: number;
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
  /** When set, a ruler of bar numbers sits on top; clicking or dragging on it moves the playhead here. */
  onSeek?: (tick: number) => void;
  /** Where playback will start (shown on the ruler), and where pasted notes go. */
  seekTick?: number;
  /** Ctrl + mouse wheel zooms: called with how much to zoom by. */
  onZoom?: (factor: number) => void;
}

/** Notes copied with Ctrl+C, kept between sections, with the first one starting at tick 0. */
let clipboard: Note[] = [];
const RULER_HEIGHT = 20;

export type RollTool = 'place' | 'select' | 'erase' | 'pan';

interface Drag {
  mode: 'move' | 'resize';
  /** The note under the pointer. */
  index: number;
  /** Every note being dragged, by index, as it was when the drag started. */
  originals: Map<number, Note>;
  startX: number;
  startY: number;
  lastPitch: number;
  /** True for a note created by this same click: committing it is the edit. */
  created: boolean;
  moved: boolean;
  /** A plain click on a note that was part of a bigger selection selects just that note. */
  collapse: boolean;
}

/** A box being dragged out with the select tool, in pixels from the top left of the grid. */
interface Marquee {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Shift held: add to the notes already selected. */
  additive: boolean;
  base: number[];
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
 * With the select tool, drag a box over notes to select several; moving,
 * lengthening, arrow keys and Delete then act on all of them.
 */

export function PianoRoll(props: PianoRollProps) {
  const { notes, lengthTicks, ticksPerBar, beatTicks, grid, noteLength, musicKey, scaleLock } = props;
  const PX = props.pxPerTick ?? PX_PER_TICK;
  const [draft, setDraft] = useState<Note[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const [marquee, setMarquee] = useState<Marquee | null>(null);
  const marqueeRef = useRef<Marquee | null>(null);
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** How far the roll is scrolled sideways, so the piano keys can stay pinned on the left. */
  const [scrollX, setScrollX] = useState(0);
  /** A middle-button drag that pans the view. */
  const pan = useRef<{ x: number; y: number; left: number; top: number; id: number } | null>(null);

  const tool = props.tool ?? 'place';

  // Ctrl + wheel zooms around the mouse; needs a listener that may cancel the browser's own page zoom.
  const zoomRef = useRef(props.onZoom);
  zoomRef.current = props.onZoom;
  /** The tick under the mouse when zooming, and where it was on screen, so it stays put. */
  const zoomAnchor = useRef<{ tick: number; offset: number } | null>(null);
  const pxRef = useRef(PX);
  pxRef.current = PX;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !zoomRef.current) return;
      e.preventDefault();
      const offset = e.clientX - el.getBoundingClientRect().left;
      zoomAnchor.current = { tick: (el.scrollLeft + offset - KEYS_WIDTH) / pxRef.current, offset };
      zoomRef.current(e.deltaY < 0 ? 1.25 : 0.8);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  // After a zoom, scroll so the same moment stays under the mouse (or the playhead stays in view).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const a = zoomAnchor.current;
    zoomAnchor.current = null;
    if (!el || !a) return;
    el.scrollLeft = Math.max(0, KEYS_WIDTH + a.tick * PX - a.offset);
  }, [PX]);

  // Keep the playhead in view while playing.
  useEffect(() => {
    const el = scrollRef.current;
    const t = props.playheadTick;
    if (!el || t == null) return;
    const x = KEYS_WIDTH + t * PX;
    if (x < el.scrollLeft + KEYS_WIDTH || x > el.scrollLeft + el.clientWidth - 40) {
      el.scrollLeft = Math.max(0, x - KEYS_WIDTH - el.clientWidth * 0.15);
    }
  }, [props.playheadTick, PX]);

  /** Moves the playhead to where the ruler was clicked. */
  function seekFromRuler(e: PointerEvent<SVGSVGElement>) {
    if (!props.onSeek) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - KEYS_WIDTH;
    props.onSeek(Math.max(0, Math.min(lengthTicks - grid, snapNearest(x / PX, grid))));
  }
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

  // Drop selected notes that disappear (for example after undo).
  useEffect(() => {
    if (selected.some((i) => i >= notes.length)) setSelected(selected.filter((i) => i < notes.length));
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

  function startDrag(
    e: PointerEvent,
    d: Omit<Drag, 'startX' | 'startY' | 'moved' | 'collapse'>,
    list: Note[],
    collapse = false,
  ) {
    svgRef.current?.setPointerCapture?.(e.pointerId);
    drag.current = { ...d, startX: e.clientX, startY: e.clientY, moved: false, collapse };
    setDraft(list);
    setSelected([...d.originals.keys()]);
  }

  /** Indices of the notes that touch a box drawn on the grid. */
  function notesInBox(m: Marquee): number[] {
    const left = Math.min(m.x0, m.x1);
    const right = Math.max(m.x0, m.x1);
    const top = Math.min(m.y0, m.y1);
    const bottom = Math.max(m.y0, m.y1);
    const out: number[] = [];
    notes.forEach((n, i) => {
      const x0 = n.tick * PX;
      const x1 = (n.tick + n.dur) * PX;
      const y0 = rowOf(n.pitch) * ROW_HEIGHT;
      const y1 = y0 + ROW_HEIGHT;
      if (x1 >= left && x0 <= right && y1 >= top && y0 <= bottom) out.push(i);
    });
    return out;
  }

  function onGridPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const { x, y } = pointFromEvent(e);
    // The select tool drags out a box; every note it touches is selected.
    if (tool === 'select' && !props.onCursor) {
      svgRef.current?.setPointerCapture?.(e.pointerId);
      const m = { x0: x, y0: y, x1: x, y1: y, additive: e.shiftKey, base: e.shiftKey ? selected : [], moved: false };
      marqueeRef.current = m;
      setMarquee(m);
      if (!e.shiftKey) setSelected([]);
      return;
    }
    // Only the place tool adds notes; elsewhere a click on empty space clears the selection.
    if (tool !== 'place' && !props.onCursor) {
      setSelected([]);
      return;
    }
    if (x < 0 || y < 0 || y >= height) return;
    const tick = snapDown(x / PX, grid);
    if (props.onCursor) {
      props.onCursor(Math.min(tick, lengthTicks - grid));
      return;
    }
    const note = fitNote({ tick, dur: noteLength, pitch: pitchAtY(y) }, lengthTicks, grid);
    const result = addNote(notes, note);
    props.onPreview(note.pitch);
    startDrag(
      e,
      { mode: 'move', index: result.index, originals: new Map([[result.index, note]]), lastPitch: note.pitch, created: true },
      result.notes,
    );
  }

  function onNotePointerDown(e: PointerEvent, index: number) {
    if (e.button !== 0 || tool === 'pan') return;
    e.stopPropagation();
    if (tool === 'erase') {
      remove([index]);
      return;
    }
    // Shift-click adds a note to the selection, or takes it out.
    if (e.shiftKey) {
      setSelected(selectedSet.has(index) ? selected.filter((i) => i !== index) : [...selected, index]);
      return;
    }
    const note = notes[index];
    const noteEndX = (note.tick + note.dur) * PX;
    const mode = noteEndX - pointFromEvent(e).x <= RESIZE_HANDLE_PX ? 'resize' : 'move';
    if (mode === 'move') props.onPreview(note.pitch);
    // Grabbing one of several selected notes drags them all together.
    const group = selectedSet.has(index) ? selected : [index];
    const originals = new Map(group.map((i) => [i, notes[i]] as [number, Note]));
    startDrag(e, { mode, index, originals, lastPitch: note.pitch, created: false }, notes, group.length > 1);
  }

  function onPointerMove(e: PointerEvent) {
    const m = marqueeRef.current;
    if (m) {
      const { x, y } = pointFromEvent(e);
      const next = { ...m, x1: x, y1: y, moved: m.moved || Math.abs(x - m.x0) > 3 || Math.abs(y - m.y0) > 3 };
      marqueeRef.current = next;
      setMarquee(next);
      if (next.moved) setSelected([...new Set([...next.base, ...notesInBox(next)])]);
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / PX;
    const dy = e.clientY - d.startY;
    if (Math.abs(e.clientX - d.startX) > 2 || Math.abs(dy) > 2) d.moved = true;
    const dTick = snapNearest(dx, grid);
    const dRow = Math.round(dy / ROW_HEIGHT);
    const moved = new Map<number, Note>();
    for (const [i, original] of d.originals) {
      let next: Note;
      if (d.mode === 'resize') {
        next = { ...original, dur: Math.max(grid, snapNearest(original.dur + dx, grid)) };
      } else {
        const row = Math.min(rows.length - 1, Math.max(0, rowOf(original.pitch) + dRow));
        next = { ...original, tick: original.tick + dTick, pitch: dRow === 0 ? original.pitch : rows[row] };
      }
      moved.set(i, fitNote(next, lengthTicks, grid));
    }
    const lead = moved.get(d.index)!;
    if (lead.pitch !== d.lastPitch) {
      d.lastPitch = lead.pitch;
      props.onPreview(lead.pitch);
    }
    setDraft((cur) => (cur ?? notes).map((n, i) => moved.get(i) ?? n));
  }

  function onPointerUp() {
    const m = marqueeRef.current;
    if (m) {
      marqueeRef.current = null;
      setMarquee(null);
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d || !draft) {
      setDraft(null);
      return;
    }
    if (d.created || d.moved) {
      // Dropping a note exactly onto another replaces that other note.
      let list = draft.filter((_, i) => !d.originals.has(i));
      const placed = [...d.originals.keys()].map((i) => confirmed(draft[i]));
      for (const n of placed) list = addNote(list, n).notes;
      props.onCommit(list);
      setSelected(placed.map((n) => list.indexOf(n)).filter((i) => i >= 0));
    } else if (d.collapse) {
      setSelected([d.index]);
    }
    setDraft(null);
  }

  function remove(indices: number[]) {
    const gone = new Set(indices);
    props.onCommit(notes.filter((_, i) => !gone.has(i)));
    setSelected([]);
  }

  function onKeyDown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelected(notes.map((_, i) => i));
      return;
    }
    const sel = selected.filter((i) => i < notes.length);
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    // Copy, cut, paste and duplicate, as in other programs.
    if (mod && (k === 'c' || k === 'x') && sel.length) {
      e.preventDefault();
      const chosen = sortNotes(sel.map((i) => notes[i]));
      const first = chosen[0].tick;
      clipboard = chosen.map((n) => ({ ...n, tick: n.tick - first }));
      if (k === 'x') remove(sel);
      return;
    }
    if (mod && (k === 'v' || k === 'd')) {
      let copied = clipboard;
      let at = props.seekTick ?? 0;
      if (k === 'd') {
        // Duplicate: a copy of the selection straight after it.
        if (!sel.length) return;
        const chosen = sortNotes(sel.map((i) => notes[i]));
        const first = chosen[0].tick;
        const end = Math.max(...chosen.map((n) => n.tick + n.dur));
        copied = chosen.map((n) => ({ ...n, tick: n.tick - first }));
        at = first + Math.ceil((end - first) / grid) * grid;
      }
      if (!copied.length) return;
      e.preventDefault();
      const pasted = copied
        .map((n) => ({ ...n, tick: n.tick + at }))
        .filter((n) => n.tick < lengthTicks)
        .map((n) => fitNote(n, lengthTicks, grid));
      let list = notes;
      for (const n of pasted) list = addNote(list, n).notes;
      props.onCommit(list);
      setSelected(pasted.map((n) => list.indexOf(n)).filter((i) => i >= 0));
      return;
    }
    // Shift + up or down moves the selected notes a whole octave.
    if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && sel.length) {
      e.preventDefault();
      const step = e.key === 'ArrowUp' ? 12 : -12;
      if (sel.some((i) => notes[i].pitch + step > HIGHEST_PITCH || notes[i].pitch + step < LOWEST_PITCH)) return;
      const moved = sel.map((i) => confirmed({ ...notes[i], pitch: notes[i].pitch + step }));
      const replaced = new Map(sel.map((i, j) => [i, moved[j]] as [number, Note]));
      const list = sortNotes(notes.map((n, i) => replaced.get(i) ?? n));
      props.onCommit(list);
      if (sel.length === 1) props.onPreview(moved[0].pitch);
      setSelected(moved.map((n) => list.indexOf(n)));
      return;
    }
    // Q lines the selected notes (or every note) up with the grid.
    if (e.key.toLowerCase() === 'q' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const chosen = sel.map((i) => notes[i]);
      const list = snapNotesToGrid(notes, grid, sel.length ? new Set(sel) : undefined);
      props.onCommit(list);
      setSelected(chosen.map((n) => list.findIndex((m) => m.pitch === n.pitch && Math.abs(m.tick - n.tick) <= grid / 2)).filter((i) => i >= 0));
      return;
    }
    if (!sel.length) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(sel);
      return;
    }
    if (e.key === 'Escape') {
      setSelected([]);
      return;
    }
    let change: ((n: Note) => Note | null) | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const step = e.key === 'ArrowUp' ? -1 : 1;
      change = (n) => {
        const row = rowOf(n.pitch) + step;
        return row < 0 || row >= rows.length ? null : { ...n, pitch: rows[row] };
      };
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const step = e.key === 'ArrowLeft' ? -grid : grid;
      change = (n) => ({ ...n, tick: n.tick + step });
    } else if (e.key === 'Enter') {
      // Enter marks notes the app was unsure about as checked.
      change = (n) => ({ ...n });
    }
    if (!change) return;
    e.preventDefault();
    const nextNotes: Note[] = [];
    for (const i of sel) {
      const next = change(notes[i]);
      // A note at the top or bottom of the roll stops the whole group moving.
      if (!next) return;
      nextNotes.push(confirmed(fitNote(next, lengthTicks, grid)));
    }
    if (sel.length === 1 && nextNotes[0].pitch !== notes[sel[0]].pitch) props.onPreview(nextNotes[0].pitch);
    const replaced = new Map(sel.map((i, k) => [i, nextNotes[k]] as [number, Note]));
    const list = sortNotes(notes.map((n, i) => replaced.get(i) ?? n));
    props.onCommit(list);
    setSelected(nextNotes.map((n) => list.indexOf(n)));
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
  // Bar numbers for the ruler, with a tick at each bar.
  const barLines = [];
  for (let t = 0, b = 1; t < lengthTicks; t += ticksPerBar, b++) {
    barLines.push(
      <g key={t}>
        <line className="ruler-bar" x1={t * PX} x2={t * PX} y1={8} y2={RULER_HEIGHT} />
        <text className="ruler-label" x={t * PX + 4} y={14}>
          {b}
        </text>
      </g>,
    );
  }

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
      {props.onSeek && (
        <svg
          className="ruler"
          width={KEYS_WIDTH + width}
          height={RULER_HEIGHT}
          aria-label="Bar numbers. Click to move the playhead."
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            seekFromRuler(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) seekFromRuler(e);
          }}
        >
          <g transform={`translate(${KEYS_WIDTH},0)`}>
            <rect className="ruler-bg" x={0} y={0} width={width} height={RULER_HEIGHT} />
            {barLines}
            {props.endTick != null && props.endTick < lengthTicks && (
              <rect className="past-end" x={props.endTick * PX} y={0} width={(lengthTicks - props.endTick) * PX} height={RULER_HEIGHT} />
            )}
            {props.seekTick != null && props.playheadTick == null && (
              <path className="seek-mark" d={`M${props.seekTick * PX - 5} 4 L${props.seekTick * PX + 5} 4 L${props.seekTick * PX} 12 Z`} />
            )}
            {props.playheadTick != null && (
              <path className="seek-mark playing" d={`M${props.playheadTick * PX - 5} 4 L${props.playheadTick * PX + 5} 4 L${props.playheadTick * PX} 12 Z`} />
            )}
          </g>
          <rect className="ruler-corner" x={scrollX} y={0} width={KEYS_WIDTH} height={RULER_HEIGHT} />
        </svg>
      )}
      <svg
        ref={svgRef}
        width={KEYS_WIDTH + width}
        height={height}
        tabIndex={0}
        role="application"
        aria-label="Piano roll. Click to add a note; drag to move; drag the right edge to lengthen; With the select tool, drag a box to select several notes. Shift-click adds a note. Delete or right-click removes; arrow keys move, Shift with up or down moves an octave; Ctrl+C, X, V and D copy, cut, paste at the playhead and duplicate."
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
            {props.endTick != null && props.endTick < lengthTicks && (
              <>
                <rect className="past-end" x={props.endTick * PX} y={0} width={(lengthTicks - props.endTick) * PX} height={height} />
                <line className="part-end" x1={props.endTick * PX} x2={props.endTick * PX} y1={0} y2={height} />
              </>
            )}
          </g>
          {!props.onSeek && barLabels}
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
                  className={`note${selectedSet.has(i) ? ' selected' : ''}${outOfKey ? ' out-of-key' : ''}${n.unsure ? ' unsure' : ''}${fit && fit !== 'chord' ? ` fit-${fit}` : ''}`}
                  x={n.tick * PX + 0.5}
                  y={rowOf(n.pitch) * ROW_HEIGHT + 1}
                  width={Math.max(4, n.dur * PX - 1)}
                  height={ROW_HEIGHT - 2}
                  rx={3}
                  aria-label={`Note ${pitchName(n.pitch, flats)}${outOfKey ? ' (out of key)' : ''}${fitLabel}${n.unsure ? ' (unsure)' : ''}`}
                  onPointerDown={(e) => onNotePointerDown(e, i)}
                  onPointerEnter={(e) => {
                    // The eraser also removes notes it is dragged across.
                    if (tool === 'erase' && e.buttons === 1) remove([i]);
                  }}
                  onDoubleClick={() => remove([i])}
                  onContextMenu={(e) => {
                    // Right-click removes a note, as in most music programs.
                    e.preventDefault();
                    remove([i]);
                  }}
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
          {marquee?.moved && (
            <rect
              className="marquee"
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              aria-hidden="true"
            />
          )}
          {props.cursorTick != null && (
            <line
              className="cursor"
              x1={props.cursorTick * PX}
              x2={props.cursorTick * PX}
              y1={0}
              y2={height}
            />
          )}
          {props.playheadTick === null && props.seekTick != null && props.seekTick > 0 && (
            <line className="playhead seek" x1={props.seekTick * PX} x2={props.seekTick * PX} y1={0} y2={height} />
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
