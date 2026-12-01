import { useEffect, useRef, useState } from 'react';
import type { Note, Section, SongMeta } from '../song/model';
import { TICKS_PER_BEAT } from '../song/model';
import { addNote, fitNote, GRID_OPTIONS, sectionLength, ticksPerBar } from '../song/melody';
import { parseKey } from '../music/theory';
import { chordPitches } from '../music/chords';
import { OCTAVE_DOWN_KEY, OCTAVE_UP_KEY, pitchForKey } from '../music/keyboard';
import { playClicks, playNotes, previewPitch, stopPlayback } from '../audio/player';
import { listenToMidi, type MidiStatus } from '../audio/midiInput';
import { tapsToNotes, type Tap } from '../song/tap';
import {
  decodeAudioFile,
  playRecording,
  startRecording,
  stopRecordingPlayback,
  type ActiveRecording,
  type Recording,
} from '../audio/recorder';
import { trackPitch } from '../audio/pitch';
import { transcribe, type TracePoint, type TranscribeResult } from '../song/transcribe';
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
  const [loopBar, setLoopBar] = useState<number | null>(null);
  const [midi, setMidi] = useState<MidiStatus | null>(null);
  const [tapState, setTapState] = useState<'off' | 'countin' | 'recording'>('off');
  const [singState, setSingState] = useState<'off' | 'countin' | 'recording' | 'working'>('off');
  const [singClicks, setSingClicks] = useState(false);
  const [singMessage, setSingMessage] = useState<string | null>(null);
  const [heard, setHeard] = useState<{ rec: Recording; startAt: number; trace: TracePoint[]; sectionId: string } | null>(
    null,
  );
  const [showTrace, setShowTrace] = useState(true);
  const [heardSpeed, setHeardSpeed] = useState(1);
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

  const musicKey = parseKey(meta.key);
  const length = sectionLength(section, meta);
  const beatTicks = Math.round(TICKS_PER_BEAT * (4 / meta.timeSignature[1]));

  const barTicks = ticksPerBar(meta);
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

  async function play() {
    stop();
    const me = run.current;
    if (loopBar === null) {
      await playNotes(notesBetween(0, length), meta.tempo, length, stop);
      if (me === run.current) animatePlayhead(0, length);
      return;
    }
    // Loop one bar until stopped, picking up any edits on each repeat.
    const from = loopBar * barTicks;
    const again = async () => {
      if (me !== run.current) return;
      await playNotes(notesBetween(from, from + barTicks), meta.tempo, barTicks, again);
      if (me === run.current) animatePlayhead(from, barTicks);
    };
    await again();
  }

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

  async function openRecording(file: File) {
    stop();
    setSingMessage(null);
    setSingState('working');
    try {
      await analyse(await decodeAudioFile(file), null);
    } catch (e) {
      setSingState('off');
      setSingMessage(e instanceof Error ? e.message : String(e));
    }
  }

  /** Turns a recording into notes and puts them in this section. */
  async function analyse(rec: Recording, startAt: number | null) {
    // Let the page show "Listening…" before the work starts.
    await new Promise((r) => setTimeout(r, 20));
    const result = transcribe(trackPitch(rec.samples, rec.sampleRate), {
      tempo: meta.tempo,
      startAt,
      grid,
      length,
    });
    setHeard({ rec, startAt: result.startAt, trace: result.trace, sectionId: section.id });
    setSingState('off');
    setSingMessage(describeResult(result));
    if (result.notes.length) onChangeNotes(result.notes);
  }

  /**
   * Plays the recording under the section, with the playhead. With a loop bar
   * chosen, repeats just that bar of the recording.
   */
  function playHeard() {
    if (!heard) return;
    stop();
    const me = run.current;
    const recSeconds = heard.rec.samples.length / heard.rec.sampleRate;
    const sectionEnd = Math.min(recSeconds, heard.startAt + length / ticksPerSecond);
    const looping = loopBar !== null;
    const fromTick = looping ? loopBar * barTicks : 0;
    const from = heard.startAt + fromTick / ticksPerSecond;
    const loop = looping ? { start: from, end: Math.min(recSeconds, from + barTicks / ticksPerSecond) } : undefined;
    const spanTicks = looping ? barTicks : (sectionEnd - heard.startAt) * ticksPerSecond;
    if (spanTicks <= 0 || from >= recSeconds) return;
    void playRecording(heard.rec, from, heardSpeed, undefined, loop);
    // Without a loop, stop at the end of the section.
    if (!looping) tapTimers.current.push(setTimeout(stop, ((spanTicks / ticksPerSecond) * 1000) / heardSpeed + 50));
    const started = performance.now() + 20;
    const step = () => {
      if (me !== run.current) return;
      const elapsed = ((performance.now() - started) / 1000) * ticksPerSecond * heardSpeed;
      if (!looping && elapsed >= spanTicks) return setPlayhead(null);
      setPlayhead(fromTick + Math.max(0, looping ? elapsed % spanTicks : elapsed));
      frame.current = requestAnimationFrame(step);
    };
    step();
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
    if (cursor >= length) return;
    const note = fitNote({ tick: cursor, dur: noteLength, pitch }, length, grid);
    onChangeNotes(addNote(latest.current.melody, note).notes);
    void previewPitch(pitch);
    setCursor(Math.min(length, note.tick + note.dur));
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

  // Stop sound when leaving the section or the editor.
  useEffect(() => stop, [section.id]);
  const heardHere = heard && heard.sectionId === section.id ? heard : null;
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
      const key = e.key.toLowerCase();
      if (key === OCTAVE_DOWN_KEY || key === OCTAVE_UP_KEY) {
        setOctave((o) => Math.min(7, Math.max(1, o + (key === OCTAVE_UP_KEY ? 1 : -1))));
      } else if (key === ' ') {
        setCursor((c) => Math.min(length - grid, c + noteLength));
      } else if (key === 'arrowleft' || key === 'arrowright') {
        setCursor((c) => Math.min(length - grid, Math.max(0, c + (key === 'arrowleft' ? -grid : grid))));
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

  return (
    <section className="panel" aria-labelledby="melody-heading" data-tour="melody">
      <h2 id="melody-heading">Melody: {section.name}</h2>
      <div className="toolbar">
        {playhead === null && tapState === 'off' && singState === 'off' ? (
          <button className="primary" onClick={play}>
            ▶ Play
          </button>
        ) : (
          <button
            className="primary"
            disabled={singState === 'working'}
            onClick={tapState !== 'off' ? finishTapping : singState === 'recording' ? () => void finishSinging() : stop}
          >
            ■ Stop
          </button>
        )}
        <label className="inline">
          Loop
          <select
            value={loopBar ?? ''}
            onChange={(e) => {
              stop();
              setLoopBar(e.target.value === '' ? null : Number(e.target.value));
            }}
          >
            <option value="">Off (play the section)</option>
            {Array.from({ length: section.bars }, (_, i) => (
              <option key={i} value={i}>
                Bar {i + 1}
              </option>
            ))}
          </select>
        </label>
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
        <button disabled={tapState !== 'off'} onClick={startTapping}>
          ⏺ Tap rhythm
        </button>
      </div>
      <div className="toolbar">
        <button data-tour="sing" disabled={singState !== 'off' || tapState !== 'off'} onClick={() => void startSinging()}>
          🎤 Sing it
        </button>
        <label className="inline" title="Use headphones, or the clicks are recorded too">
          <input type="checkbox" checked={singClicks} onChange={(e) => setSingClicks(e.target.checked)} />
          Click while I sing (headphones)
        </label>
        <label className={`button${singState !== 'off' ? ' disabled' : ''}`}>
          📂 Open recording…
          <input
            type="file"
            accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg"
            hidden
            disabled={singState !== 'off'}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void openRecording(file);
              e.target.value = '';
            }}
          />
        </label>
        {heardHere && (
          <>
            <button disabled={singState !== 'off'} onClick={playHeard}>
              🔊 Hear recording{loopBar !== null ? ` (bar ${loopBar + 1})` : ''}
            </button>
            <label className="inline">
              <input type="checkbox" checked={showTrace} onChange={(e) => setShowTrace(e.target.checked)} />
              Show sung pitch
            </label>
            <label className="inline">
              Speed
              <select value={heardSpeed} onChange={(e) => setHeardSpeed(Number(e.target.value))}>
                <option value={1}>Normal</option>
                <option value={0.75}>3/4</option>
                <option value={0.5}>Half</option>
              </select>
            </label>
          </>
        )}
      </div>
      {singState !== 'off' && (
        <p className="typing-help" role="status">
          {singState === 'countin' && 'Get ready: one bar of clicks, then sing or hum the melody of this section.'}
          {singState === 'recording' && 'Listening… sing or hum the melody. Press Stop when you are done.'}
          {singState === 'working' && 'Working out the notes…'}
        </p>
      )}
      {singState === 'off' && singMessage && (
        <p className="typing-help" role="status">
          {singMessage}
        </p>
      )}
      {tapState !== 'off' && (
        <p className="typing-help" role="status">
          {tapState === 'countin'
            ? 'Get ready: one bar of clicks, then tap the rhythm on the Space bar (hold it for long notes).'
            : 'Tapping… press Space for each note. Press Stop when you are done.'}{' '}
          This replaces the melody of this section; Undo brings the old one back. Afterwards, drag notes up
          or down (or select one and use the arrow keys) to set their pitches.
        </p>
      )}
      {typing && (
        <p className="typing-help">
          {scaleLock && musicKey
            ? 'Keys A S D F G H J K play the 8 notes of the scale (do re mi fa so la ti do).'
            : 'Keys A to K play the white piano keys from C; W E T Y U play the black keys.'}{' '}
          Space leaves a gap, ← → move the cursor, Z and X change octave (now {octave}). Click in the piano
          roll to move the cursor.{' '}
          {midi?.kind === 'connected' && `MIDI keyboard ready (${midi.names.join(', ')}): play to enter notes.`}
          {midi?.kind === 'none' && 'No MIDI keyboard found; plug one in to play notes in.'}
          {midi?.kind === 'unsupported' && 'This browser cannot use MIDI keyboards (try Chrome or Edge).'}
          {midi?.kind === 'denied' && 'MIDI keyboard access was not allowed.'}
        </p>
      )}
      {musicKey === null && (
        <p className="muted hint">Tip: choose a key in Song details to show only the notes that fit it.</p>
      )}
      <PianoRoll
        notes={section.melody}
        lengthTicks={length}
        ticksPerBar={barTicks}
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
        trace={heardHere && showTrace ? heardHere.trace : null}
        chords={section.chords}
      />
      <p className="muted hint">
        Click to add a note. Drag to move it, drag its right edge to change its length. Double-click or press
        Delete to remove it. Click a key on the left to hear it.
        {section.chords.length > 0 &&
          ' Faded notes are passing notes between chord notes; notes with a red dashed edge clash with their chord.'}
      </p>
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
      `${unsure} note${unsure === 1 ? ' is' : 's are'} shown in pink because the app is not sure about ${unsure === 1 ? 'it' : 'them'}: listen, then drag to fix, or select and press Enter if right.`,
    );
  }
  parts.push('This replaced the melody of this section; Undo brings the old one back.');
  return parts.join(' ');
}
