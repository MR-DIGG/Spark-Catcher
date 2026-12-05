import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ownsKeys } from '../keys';
import type { Note, Section, SongMeta } from '../song/model';
import { TICKS_PER_BEAT } from '../song/model';
import { addNote, fitNote, GRID_OPTIONS, snapNotesToGrid, sectionLength, ticksPerBar } from '../song/melody';
import type { Key } from '../music/theory';
import { chordPitches } from '../music/chords';
import { OCTAVE_DOWN_KEY, OCTAVE_UP_KEY, pitchForKey } from '../music/keyboard';
import { audioContext, playClicks, playClicksAt, playNotes, previewPitch, stopPlayback } from '../audio/player';
import { listenToMidi, type MidiStatus } from '../audio/midiInput';
import { tapsToNotes, type Tap } from '../song/tap';
import {
  playRecording,
  startRecording,
  stopRecordingPlayback,
  type ActiveRecording,
  type Recording,
} from '../audio/recorder';
import { transcribe, type TranscribeResult } from '../song/transcribe';
import { analyseRecording, recordingSeconds, traceFor, type Take } from '../song/takes';
import { PianoRoll, type RollTool } from './PianoRoll';

/**
 * Horizontal zoom in pixels per second of music, the same at every tempo, so
 * the sung pitch line stays put when the tempo changes and the beat grid
 * stretches under it instead.
 */
const PX_PER_SECOND = 96;

const NOTE_LENGTHS = [
  { label: 'Sixteenth', ticks: TICKS_PER_BEAT / 4 },
  { label: 'Eighth', ticks: TICKS_PER_BEAT / 2 },
  { label: 'Quarter', ticks: TICKS_PER_BEAT },
  { label: 'Half', ticks: TICKS_PER_BEAT * 2 },
  { label: 'Whole', ticks: TICKS_PER_BEAT * 4 },
];

/** Melody editing for one section: toolbar, playback and the piano roll. */
const SHORTCUTS: [string, string][] = [
  ['Space', 'Play or stop'],
  ['V / P / E / H', 'Select, Place, Erase, Hand'],
  ['Drag on bar numbers', 'Move the playhead'],
  ['Drag on empty space', 'Select a box of notes (Select tool)'],
  ['Shift + click', 'Add a note to the selection'],
  ['Ctrl + A', 'Select all notes'],
  ['Ctrl + C / X / V', 'Copy, cut, paste at the playhead'],
  ['Ctrl + D', 'Duplicate the selection after itself'],
  ['Arrow keys', 'Move selected notes'],
  ['Shift + up / down', 'Move selected notes an octave'],
  ['Q', 'Line up selected notes with the grid'],
  ['Delete or right-click', 'Remove notes'],
  ['Ctrl + Z / Ctrl + Y', 'Undo, redo'],
  ['Ctrl + mouse wheel', 'Zoom in and out'],
  ['Middle mouse drag', 'Move around'],
];

/** Empty bars shown after the end of the part, so notes can be placed past the recording. */
const SPARE_BARS = 8;
const MAX_BARS = 256;

export function MelodyEditor({
  section,
  meta,
  onChangeNotes,
  take,
  onTake,
  onRecordStep,
  notice,
  beatKnown,
  header,
  beatStrip,
  status,
}: {
  section: Section;
  meta: SongMeta;
  onChangeNotes: (notes: Note[]) => void;
  /** This section's recording, if it has one. */
  take: Take | null;
  onTake: (take: Take) => void;
  /** Opens Capture to record or open a recording for this section. */
  onRecordStep: () => void;
  /** A message to show first, such as how many notes were heard. */
  notice?: string | null;
  /** True once the song's tempo comes from a recording, so singing to clicks at that tempo makes sense. */
  beatKnown: boolean;
  /** Shown at the left of the transport bar, such as which part this is. */
  header?: ReactNode;
  /** The speed and beat controls, shown under the transport bar. */
  beatStrip?: ReactNode;
  /** A line about the notes, such as how many were placed. */
  status?: string | null;
}) {
  /** The editor on screen, to tell whether it has the keyboard in split view. */
  const rootRef = useRef<HTMLElement>(null);
  const [grid, setGrid] = useState<number>(TICKS_PER_BEAT / 4);
  const [noteLength, setNoteLength] = useState<number>(TICKS_PER_BEAT);
  const scaleLock = false;
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [tool, setTool] = useState<RollTool>('select');
  const [cursor, setCursor] = useState(0);
  const [octave, setOctave] = useState(4);
  const [loopBar, setLoopBar] = useState<number | null>(null);
  const [midi, setMidi] = useState<MidiStatus | null>(null);
  const [tapState, setTapState] = useState<'off' | 'countin' | 'recording'>('off');
  const [singState, setSingState] = useState<'off' | 'countin' | 'recording' | 'working'>('off');
  const [singClicks, setSingClicks] = useState(false);
  const [singMessage, setSingMessage] = useState<string | null>(notice ?? null);
  const [showTrace, setShowTrace] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [listen, setListen] = useState<'both' | 'voice' | 'melody'>('both');
  /** A click on every beat while playing. */
  const [metronome, setMetronome] = useState(false);
  /** Horizontal zoom: 1 is the normal width. */
  const [zoom, setZoom] = useState(1);
  const zoomBy = (factor: number) => setZoom((z) => Math.min(4, Math.max(0.25, Math.round(z * factor * 100) / 100)));
  /** Where playback starts, in ticks; moved with the scrubber. */
  const [scrub, setScrub] = useState(0);
  const recorder = useRef<ActiveRecording | null>(null);
  /** Audio context time of bar 1 (just after the count-in) while singing. */
  const singStart = useRef(0);
  const frame = useRef<number | null>(null);
  /** Bumped on every stop, so a loop or tap session that was stopped ends quietly. */
  const run = useRef(0);
  const taps = useRef<Tap[]>([]);
  const tapStart = useRef(0);
  const spaceHeld = useRef(false);
  const tapTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // The latest section, for loops that keep playing while notes are edited.
  const latest = useRef(section);
  latest.current = section;

  // The melody step works with all 12 notes: the key comes later, once the tune is down.
  const musicKey = null as Key | null;
  const length = sectionLength(section, meta);
  const beatTicks = Math.round(TICKS_PER_BEAT * (4 / meta.timeSignature[1]));

  const barTicks = ticksPerBar(meta);
  /** Room to keep writing past the end of the part: the part grows as notes are placed there. */
  const room = Math.min(MAX_BARS * barTicks, length + SPARE_BARS * barTicks);
  const ticksPerSecond = (meta.tempo / 60) * TICKS_PER_BEAT;

  function stop() {
    run.current++;
    stopPlayback();
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    tapTimers.current.forEach(clearTimeout);
    tapTimers.current = [];
    setPlayhead(null);
    setTapState('off');
    stopRecordingPlayback();
    recorder.current?.cancel();
    recorder.current = null;
    setSingState((s) => (s === 'working' ? s : 'off'));
  }

  /** Moves the playhead from `fromTick`, starting `delayMs` from now, for `ticks` ticks. */
  function animatePlayhead(fromTick: number, ticks: number, delayMs = 0) {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    const started = performance.now() + delayMs;
    const step = () => {
      const elapsed = Math.max(0, ((performance.now() - started) / 1000) * ticksPerSecond);
      if (elapsed >= ticks) return;
      setPlayhead(fromTick + elapsed);
      frame.current = requestAnimationFrame(step);
    };
    step();
  }

  /** Melody plus quieter chord notes between two ticks, moved to start at 0. */
  function notesBetween(from: number, to: number) {
    const s = latest.current;
    const chordNotes = s.chords.flatMap((c) =>
      chordPitches(c.symbol).map((pitch) => ({ tick: c.tick, dur: c.dur, pitch, velocity: 0.35 })),
    );
    return [...s.melody, ...chordNotes]
      .filter((n) => n.tick >= from && n.tick < to)
      .map((n) => ({ ...n, tick: n.tick - from, dur: Math.min(n.dur, to - n.tick) }));
  }

  /**
   * Plays from `fromTick` to the end of the section (or loops the chosen bar):
   * the written melody, the recording, or both together, in time.
   */
  async function playFrom(fromTick: number) {
    stop();
    const me = run.current;
    const looping = loopBar !== null;
    const from = looping ? loopBar * barTicks : Math.max(0, Math.min(fromTick, length));
    const to = looping ? from + barTicks : length;
    if (from >= to) return;
    const ctx = await audioContext();
    if (me !== run.current) return;
    const at = ctx.currentTime + 0.15;
    const voice = voiceTake && listen !== 'melody';
    if (listen !== 'voice' || !voiceTake) await playNotes(notesBetween(from, to), meta.tempo * speed, to - from, () => {}, at);
    if (metronome) {
      const clicks: { at: number; accent: boolean }[] = [];
      for (let t = Math.ceil(from / beatTicks) * beatTicks; t < to; t += beatTicks) {
        clicks.push({ at: at + (t - from) / ticksPerSecond / speed, accent: t % barTicks === 0 });
      }
      await playClicksAt(clicks);
    }
    if (voice) {
      const recFrom = voiceTake.startAt + from / ticksPerSecond;
      // Bar 1 can start before the recording does (a pickup): then the voice comes in a little later.
      if (recFrom < recordingSeconds(voiceTake.rec))
        void playRecording(voiceTake.rec, Math.max(0, recFrom), speed, undefined, undefined, at + Math.max(0, -recFrom) / speed);
    }
    if (me !== run.current) return;
    const leadMs = (at - ctx.currentTime) * 1000;
    const spanMs = ((to - from) / ticksPerSecond / speed) * 1000;
    tapTimers.current.push(
      setTimeout(() => {
        if (me !== run.current) return;
        if (looping) void playFrom(from);
        else stop();
      }, leadMs + spanMs + 30),
    );
    const started = performance.now() + leadMs;
    const step = () => {
      if (me !== run.current) return;
      const elapsed = Math.max(0, ((performance.now() - started) / 1000) * ticksPerSecond * speed);
      if (elapsed < to - from) setPlayhead(from + elapsed);
      frame.current = requestAnimationFrame(step);
    };
    step();
  }
  const playing = playhead !== null && tapState === 'off' && singState === 'off';
  const togglePlayRef = useRef(() => {});
  togglePlayRef.current = () => {
    if (singState !== 'off') return;
    if (playhead !== null) stop();
    else void playFrom(scrub);
  };

  /** Tap rhythm: one bar of count-in clicks, then each Space press over the section becomes a note. */
  async function startTapping() {
    stop();
    const me = run.current;
    taps.current = [];
    const beats = meta.timeSignature[0];
    const barSeconds = barTicks / ticksPerSecond;
    const { lead } = await playClicks(section.bars + 1, beats, meta.tempo);
    if (me !== run.current) return;
    const startMs = (lead + barSeconds) * 1000;
    tapStart.current = performance.now() + startMs;
    setTapState('countin');
    tapTimers.current.push(setTimeout(() => setTapState('recording'), startMs));
    tapTimers.current.push(setTimeout(finishTapping, startMs + (length / ticksPerSecond) * 1000 + 100));
    animatePlayhead(0, length, startMs);
  }

  function finishTapping() {
    // A note still held down when tapping ends lasts until now.
    const last = taps.current[taps.current.length - 1];
    if (last && spaceHeld.current) last.up = (performance.now() - tapStart.current) / 1000;
    spaceHeld.current = false;
    const pitch = musicKey ? 60 + musicKey.tonic : 60;
    const notes = tapsToNotes(taps.current, meta.tempo, grid, length, pitch);
    stop();
    if (notes.length) onChangeNotes(notes);
  }

  /** Sing it: one bar of count-in clicks, then record the section and turn the singing into notes. */
  async function startSinging() {
    stop();
    setSingMessage(null);
    const me = run.current;
    let active: ActiveRecording;
    try {
      active = await startRecording();
    } catch (e) {
      setSingMessage(e instanceof Error ? e.message : String(e));
      return;
    }
    if (me !== run.current) {
      active.cancel();
      return;
    }
    recorder.current = active;
    const beats = meta.timeSignature[0];
    const barSeconds = barTicks / ticksPerSecond;
    const { lead, at } = await playClicks(singClicks ? section.bars + 1 : 1, beats, meta.tempo);
    if (me !== run.current) return;
    singStart.current = at + barSeconds;
    const startMs = (lead + barSeconds) * 1000;
    setSingState('countin');
    tapTimers.current.push(setTimeout(() => setSingState('recording'), startMs));
    tapTimers.current.push(setTimeout(() => void finishSinging(), startMs + (length / ticksPerSecond) * 1000 + 300));
    animatePlayhead(0, length, startMs);
  }

  async function finishSinging() {
    const active = recorder.current;
    if (!active) return;
    recorder.current = null;
    const first = active.startTime();
    stop();
    setSingState('working');
    const rec = await active.stop();
    await analyse(rec, first === null ? null : singStart.current - first);
  }

  /** Turns a recording into notes and puts them in this section. */
  async function analyse(rec: Recording, startAt: number | null) {
    // Let the page show "Listening…" before the work starts.
    await new Promise((r) => setTimeout(r, 20));
    const result = transcribe(analyseRecording(rec).frames, {
      tempo: meta.tempo,
      startAt,
      grid,
      length,
    });
    onTake({ rec, startAt: result.startAt });
    setSingState('off');
    setSingMessage(describeResult(result));
    if (result.notes.length) onChangeNotes(result.notes);
  }

  // During tap rhythm, Space down starts a note and Space up ends it.
  useEffect(() => {
    if (tapState === 'off') return;
    const now = () => (performance.now() - tapStart.current) / 1000;
    function down(e: globalThis.KeyboardEvent) {
      if (e.key !== ' ') return;
      e.preventDefault();
      if (e.repeat) return;
      spaceHeld.current = true;
      const t = now();
      // Allow a tap slightly before bar 1, which is how people naturally hit the first beat.
      if (t > -0.15) taps.current.push({ down: Math.max(0, t), up: Math.max(0, t) });
    }
    function up(e: globalThis.KeyboardEvent) {
      if (e.key !== ' ') return;
      spaceHeld.current = false;
      const last = taps.current[taps.current.length - 1];
      if (last) last.up = Math.max(last.down, now());
    }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [tapState]);

  /** Adds a typed or played note at the cursor and moves the cursor on. */
  function enterPitch(pitch: number) {
    if (cursor >= room) return;
    const note = fitNote({ tick: cursor, dur: noteLength, pitch }, room, grid);
    onChangeNotes(addNote(latest.current.melody, note).notes);
    void previewPitch(pitch);
    setCursor(Math.min(room, note.tick + note.dur));
  }
  const enterRef = useRef(enterPitch);
  enterRef.current = enterPitch;

  // A plugged-in MIDI keyboard enters notes while "Type notes" is on.
  useEffect(() => {
    if (!typing) return;
    let stopListening = () => {};
    let cancelled = false;
    void listenToMidi((p) => enterRef.current(p), setMidi).then((s) => {
      if (cancelled) s();
      else stopListening = s;
    });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [typing]);

  // Tool shortcuts, as in other music and drawing programs: V select, P place, E erase, H hand.
  useEffect(() => {
    if (typing || tapState !== 'off') return;
    const tools: Record<string, RollTool> = { v: 'select', p: 'place', e: 'erase', h: 'pan' };
    function onKey(e: globalThis.KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!ownsKeys(rootRef.current)) return;
      // Space plays and stops, as in other music programs.
      if (e.key === ' ' && !e.repeat) {
        e.preventDefault();
        togglePlayRef.current();
        return;
      }
      const t = tools[e.key.toLowerCase()];
      if (t) setTool(t);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [typing, tapState]);

  // Stop sound when leaving the section or the editor.
  useEffect(() => {
    setScrub(0);
    return stop;
  }, [section.id]);
  /** The recording, once it is lined up with the beat. */
  const voiceTake = take && take.startAt !== null ? (take as Take & { startAt: number }) : null;
  const trace = useMemo(
    () => (voiceTake ? traceFor(voiceTake.rec, voiceTake.startAt, meta.tempo) : null),
    [voiceTake?.rec, voiceTake?.startAt, meta.tempo],
  );
  // A loop bar past the end of a shortened section is turned off.
  useEffect(() => {
    if (loopBar !== null && loopBar >= section.bars) setLoopBar(null);
  }, [loopBar, section.bars]);

  // Typing notes: each note key adds a note at the cursor and moves the cursor on.
  useEffect(() => {
    if (!typing || tapState !== 'off') return;
    function onKey(e: globalThis.KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (!ownsKeys(rootRef.current)) return;
      const key = e.key.toLowerCase();
      if (key === OCTAVE_DOWN_KEY || key === OCTAVE_UP_KEY) {
        setOctave((o) => Math.min(7, Math.max(1, o + (key === OCTAVE_UP_KEY ? 1 : -1))));
      } else if (key === ' ') {
        setCursor((c) => Math.min(room - grid, c + noteLength));
      } else if (key === 'arrowleft' || key === 'arrowright') {
        setCursor((c) => Math.min(room - grid, Math.max(0, c + (key === 'arrowleft' ? -grid : grid))));
      } else {
        const pitch = pitchForKey(key, octave, musicKey, scaleLock);
        if (pitch === null) return;
        enterPitch(pitch);
      }
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pos = playhead ?? scrub;
  const busy = tapState !== 'off' || singState !== 'off';
  const toolHint: Record<RollTool, string> = {
    place: 'Place: click to add a note, drag a note to move it, drag its right edge to change its length.',
    select: 'Select: click a note, or drag a box around several (Shift adds more, Ctrl+A selects all). Drag to move them; arrow keys nudge, Q lines them up with the grid, Delete removes.',
    erase: 'Erase: click or drag across notes to remove them.',
    pan: 'Hand: drag to move around. The middle mouse button does this with any tool.',
  };
  const jump = (t: number) => {
    const next = Math.max(0, Math.min(length - grid, t));
    setScrub(next);
    if (playing) void playFrom(next);
  };

  return (
    <section className="studio" ref={rootRef} aria-label={`Identify tune: ${section.name}`} data-tour="melody">
      <div className="studio-bar transport" data-tour="listen">
        {header}
        <div className="transport-buttons">
          <button className="icon" title="Back to the start" aria-label="Back to the start" onClick={() => jump(0)}>
            ⏮
          </button>
          <button className="icon" title="Back one bar" aria-label="Back one bar" onClick={() => jump(pos - barTicks)}>
            ⏪
          </button>
          {playhead === null && !busy ? (
            <button className="icon play" title="Play" aria-label="Play" onClick={() => void playFrom(scrub)}>
              ▶
            </button>
          ) : (
            <button
              className="icon play"
              title="Stop"
              aria-label="Stop"
              disabled={singState === 'working'}
              onClick={tapState !== 'off' ? finishTapping : singState === 'recording' ? () => void finishSinging() : stop}
            >
              ■
            </button>
          )}
          <button className="icon" title="Forward one bar" aria-label="Forward one bar" onClick={() => jump(pos + barTicks)}>
            ⏩
          </button>
          <button
            className={`icon${loopBar !== null ? ' on' : ''}`}
            aria-pressed={loopBar !== null}
            title={loopBar !== null ? `Looping bar ${loopBar + 1}: click to stop looping` : 'Loop the bar under the playhead'}
            aria-label="Loop this bar"
            onClick={() => {
              stop();
              setLoopBar(loopBar !== null ? null : Math.min(section.bars - 1, Math.floor(pos / barTicks)));
            }}
          >
            🔁
          </button>
        </div>
        <div className="position">
          <span className="readout" aria-live="off">
            {Math.floor(pos / barTicks) + 1}.{Math.floor((pos % barTicks) / beatTicks) + 1}
          </span>
          <input
            type="range"
            aria-label="Play from"
            min={0}
            max={length}
            step={grid}
            value={pos}
            onChange={(e) => jump(Number(e.target.value))}
          />
        </div>
        <div className="segmented" role="group" aria-label="What to hear">
          {(['voice', 'both', 'melody'] as const).map((m) => (
            <button
              key={m}
              className={(voiceTake ? listen === m : m === 'melody') ? 'on' : ''}
              aria-pressed={voiceTake ? listen === m : m === 'melody'}
              disabled={!voiceTake && m !== 'melody'}
              title={!voiceTake && m !== 'melody' ? 'Record this part first' : ''}
              onClick={() => {
                setListen(m);
                if (playing) stop();
              }}
            >
              {m === 'both' ? 'Both' : m === 'voice' ? 'Voice' : 'Notes'}
            </button>
          ))}
        </div>
        <button
          className={`icon${metronome ? ' on' : ''}`}
          aria-pressed={metronome}
          title="Click on every beat while playing"
          aria-label="Metronome"
          onClick={() => {
            setMetronome(!metronome);
            if (playing) stop();
          }}
        >
          𝅘𝅥
        </button>
        <div className="segmented" role="group" aria-label="Zoom">
          <button title="Zoom out (Ctrl + mouse wheel)" aria-label="Zoom out" disabled={zoom <= 0.25} onClick={() => zoomBy(0.8)}>
            −
          </button>
          <button title="Normal zoom" aria-label="Normal zoom" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button title="Zoom in (Ctrl + mouse wheel)" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => zoomBy(1.25)}>
            +
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Playback speed">
          {[1, 0.75, 0.5].map((v) => (
            <button key={v} className={speed === v ? 'on' : ''} aria-pressed={speed === v} onClick={() => setSpeed(v)}>
              {v === 1 ? '1×' : v === 0.75 ? '¾×' : '½×'}
            </button>
          ))}
        </div>
        <details className="tool-pop drop shortcuts">
          <summary className="chip" title="Keyboard shortcuts">
            ⌨ Keys
          </summary>
          <div className="pop-panel">
            <p className="pop-title">Shortcuts</p>
            <dl className="shortcut-list">
              {SHORTCUTS.map(([k, what]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </div>
        </details>
      </div>
      {beatStrip && <div className="studio-bar beat-bar">{beatStrip}</div>}
      <div className="studio-body">
        <div className="tool-rail" role="toolbar" aria-label="Tools" aria-orientation="vertical">
          {(
            [
              ['select', '↖', 'Select', 'V'],
              ['place', '✎', 'Place', 'P'],
              ['erase', '⌫', 'Erase', 'E'],
              ['pan', '✋', 'Hand', 'H'],
            ] as const
          ).map(([t, icon, label, key]) => (
            <button
              key={t}
              className={`tool${tool === t && !typing ? ' on' : ''}`}
              aria-pressed={tool === t && !typing}
              title={`${label} (${key})`}
              onClick={() => {
                setTyping(false);
                setTool(t);
              }}
            >
              <span className="tool-icon">{icon}</span>
              <span className="tool-label">{label}</span>
            </button>
          ))}
          <hr />
          <details className="tool-pop">
            <summary className="tool" title="Snap notes to">
              <span className="tool-icon">⊞</span>
              <span className="tool-label">Snap</span>
            </summary>
            <div className="pop-panel" role="group" aria-label="Snap to">
              <p className="pop-title">Snap to</p>
              {GRID_OPTIONS.map((g) => (
                <button key={g.ticks} className={grid === g.ticks ? 'on' : ''} aria-pressed={grid === g.ticks} onClick={() => setGrid(g.ticks)}>
                  {g.label}
                </button>
              ))}
              <button
                className="pop-action"
                title="Moves every note's start and end to the nearest grid line (press Q to do only the selected notes)"
                disabled={!section.melody.length}
                onClick={() => onChangeNotes(snapNotesToGrid(section.melody, grid))}
              >
                Line up all notes with the grid
              </button>
            </div>
          </details>
          <details className="tool-pop">
            <summary className="tool" title="Length of new notes">
              <span className="tool-icon">♩</span>
              <span className="tool-label">Length</span>
            </summary>
            <div className="pop-panel" role="group" aria-label="New note length">
              <p className="pop-title">New note length</p>
              {NOTE_LENGTHS.map((n) => (
                <button
                  key={n.ticks}
                  className={noteLength === n.ticks ? 'on' : ''}
                  aria-pressed={noteLength === n.ticks}
                  onClick={() => setNoteLength(n.ticks)}
                >
                  {n.label}
                </button>
              ))}
            </div>
          </details>
          {voiceTake && (
            <button
              className={`tool${showTrace ? ' on' : ''}`}
              aria-pressed={showTrace}
              title="Show the line of your voice"
              onClick={() => setShowTrace(!showTrace)}
            >
              <span className="tool-icon">〰</span>
              <span className="tool-label">Voice</span>
            </button>
          )}
          <hr />
          <button
            className={`tool${typing ? ' on' : ''}`}
            aria-pressed={typing}
            title="Type notes with the computer or a MIDI keyboard"
            onClick={() => setTyping(!typing)}
          >
            <span className="tool-icon">⌨</span>
            <span className="tool-label">Type</span>
          </button>
          <button className="tool" disabled={busy} title="Tap the rhythm on the Space bar" onClick={startTapping}>
            <span className="tool-icon">⏺</span>
            <span className="tool-label">Tap</span>
          </button>
          {beatKnown && (
            <details className="tool-pop">
              <summary className="tool" title="Sing this part along with clicks at the song's speed">
                <span className="tool-icon">🎤</span>
                <span className="tool-label">Sing</span>
              </summary>
              <div className="pop-panel">
                <p className="pop-title">Sing to the beat</p>
                <label className="inline" title="Use headphones, or the clicks are recorded too">
                  <input type="checkbox" checked={singClicks} onChange={(e) => setSingClicks(e.target.checked)} />
                  Clicks while I sing (headphones)
                </label>
                <button className="primary" disabled={busy} onClick={() => void startSinging()}>
                  🎤 Start
                </button>
              </div>
            </details>
          )}
          <button className="tool" disabled={singState !== 'off'} title={take ? 'Record again or open another recording' : 'Use a recording or voice memo'} onClick={onRecordStep}>
            <span className="tool-icon">🎙</span>
            <span className="tool-label">Record</span>
          </button>
        </div>
        <div className="studio-canvas">
          <PianoRoll
            notes={section.melody}
            lengthTicks={room}
            endTick={length}
            ticksPerBar={barTicks}
            beatTicks={beatTicks}
            grid={grid}
            noteLength={noteLength}
            musicKey={musicKey}
            pxPerTick={(PX_PER_SECOND * zoom) / ticksPerSecond}
            scaleLock={scaleLock}
            playheadTick={playhead}
            seekTick={scrub}
            onSeek={jump}
            onZoom={zoomBy}
            cursorTick={typing ? cursor : null}
            onCursor={typing ? setCursor : undefined}
            onCommit={onChangeNotes}
            onPreview={(p) => void previewPitch(p)}
            trace={showTrace ? trace : null}
            chords={section.chords}
            tool={tool}
            fill
          />
        </div>
      </div>
      <div className="studio-status" role="status">
        {singState === 'countin' && 'Get ready: one bar of clicks, then sing or hum the melody of this part.'}
        {singState === 'recording' && 'Listening… sing or hum the melody. Press Stop when you are done.'}
        {singState === 'working' && 'Working out the notes…'}
        {tapState === 'countin' && 'Get ready: one bar of clicks, then tap the rhythm on the Space bar (hold it for long notes).'}
        {tapState === 'recording' &&
          'Tapping… press Space for each note, then Stop. This replaces the notes of this part (Undo brings them back); then drag each note to its pitch.'}
        {!busy && typing && (
          <>
            Typing: keys A to K play the white piano keys from C; W E T Y U the black keys. Space leaves a gap, ← → move
            the cursor, Z and X change octave (now {octave}).{' '}
            {midi?.kind === 'connected' && `MIDI keyboard ready (${midi.names.join(', ')}).`}
            {midi?.kind === 'unsupported' && 'This browser cannot use MIDI keyboards (try Chrome or Edge).'}
          </>
        )}
        {!busy && !typing && (
          <>
            {[status, singMessage].filter(Boolean).join(' ')}
            {(status || singMessage) && ' '}
            <span className="muted">{toolHint[tool]}</span>
          </>
        )}
      </div>
    </section>
  );
}

function describeResult(r: TranscribeResult): string {
  if (r.notes.length === 0) {
    return r.heard === 0
      ? 'No notes were heard. Sing a little louder or closer to the microphone, and hum on "da" or "la" so each note starts clearly.'
      : 'Notes were heard, but none fell inside this section. Check the song tempo and try again.';
  }
  const parts = [`Heard ${r.notes.length} note${r.notes.length === 1 ? '' : 's'}.`];
  if (Math.abs(r.tuningCents) >= 10) {
    parts.push(
      `You sang about ${Math.abs(r.tuningCents)} cents ${r.tuningCents < 0 ? 'flat' : 'sharp'} overall (100 cents is a semitone); the notes were corrected for that.`,
    );
  }
  const unsure = r.notes.filter((n) => n.unsure).length;
  if (unsure) {
    parts.push(
      `${unsure} note${unsure === 1 ? ' is' : 's are'} shown in orange because the app is not sure about ${unsure === 1 ? 'it' : 'them'}: listen, then drag to fix, or select and press Enter if right.`,
    );
  }
  parts.push('This replaced the melody of this section; Undo brings the old one back.');
  return parts.join(' ');
}
