import { useEffect, useMemo, useRef, useState } from 'react';
import type { SongMeta } from '../song/model';
import { audioContext, playClicksAt, stopPlayback } from '../audio/player';
import { playRecording, stopRecordingPlayback } from '../audio/recorder';
import { analyseRecording, onsetsOf, recordingSeconds, type Take } from '../song/takes';
import { beatFromTaps, detectBeat } from '../song/tempo';

const TIME_SIGNATURES = ['4/4', '3/4', '6/8', '2/4', '12/8'];

/** The song tempo counts quarter notes; in 6/8 and 12/8 the beat you tap is an eighth note. */
const toSongTempo = (bpm: number, ts: [number, number]) => Math.round(bpm * (4 / ts[1]) * 10) / 10;
const fromSongTempo = (tempo: number, ts: [number, number]) => tempo * (ts[1] / 4);

/**
 * Step 2: find the beat of the recording: how fast it goes and where bar 1
 * starts. The songwriter taps along, or lets the app detect it, then checks
 * by listening to the recording with clicks on the beat.
 */
export function TempoStep({
  take,
  meta,
  onChange,
  onNext,
  onBack,
}: {
  take: Take;
  meta: SongMeta;
  /** Called with the beat as it is now set, as a song tempo (quarter notes per minute). */
  onChange: (tempo: number, timeSignature: [number, number], startAt: number) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const analysis = useMemo(() => analyseRecording(take.rec), [take.rec]);
  const detected = useMemo(() => detectBeat(onsetsOf(analysis.notes)), [analysis]);
  const [ts, setTs] = useState<[number, number]>(meta.timeSignature);
  const [bpm, setBpm] = useState(() =>
    take.startAt !== null ? fromSongTempo(meta.tempo, meta.timeSignature) : (detected?.bpm ?? fromSongTempo(meta.tempo, meta.timeSignature)),
  );
  const [firstBeat, setFirstBeat] = useState(() => take.startAt ?? detected?.firstBeat ?? analysis.notes[0]?.start ?? 0);
  const [state, setState] = useState<'off' | 'tapping' | 'checking'>('off');
  const [message, setMessage] = useState<string | null>(
    take.startAt === null
      ? detected
        ? `The app’s guess: ${Math.round(detected.bpm)} beats per minute. Press “Play with clicks” to check it, or tap along to set it yourself.`
        : 'The app could not find a beat on its own. Tap along to set it.'
      : null,
  );
  const [now, setNow] = useState<number | null>(null);
  const taps = useRef<number[]>([]);
  /** Audio context time when recording time 0 is heard. */
  const zero = useRef(0);
  const ctxRef = useRef<AudioContext | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const frame = useRef<number | null>(null);

  const seconds = recordingSeconds(take.rec);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  useEffect(() => {
    changeRef.current(toSongTempo(bpm, ts), ts, firstBeat);
  }, [bpm, ts, firstBeat]);
  const beat = 60 / bpm;
  const beatsPerBar = ts[0];

  function stop() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    stopRecordingPlayback();
    stopPlayback();
    setNow(null);
    setState('off');
  }
  useEffect(() => stop, []);

  /** Plays the recording from the start; with clicks, also a click on every beat. */
  async function start(mode: 'tapping' | 'checking') {
    stop();
    const ctx = await audioContext();
    ctxRef.current = ctx;
    const at = ctx.currentTime + 0.15;
    // What the listener hears is a little later than what is scheduled.
    zero.current = at + (ctx.outputLatency || 0);
    void playRecording(take.rec, 0, 1, undefined, undefined, at);
    if (mode === 'checking') {
      const clicks: { at: number; accent: boolean }[] = [];
      for (let k = Math.ceil(-firstBeat / beat); firstBeat + k * beat < seconds; k++) {
        clicks.push({ at: at + firstBeat + k * beat, accent: ((k % beatsPerBar) + beatsPerBar) % beatsPerBar === 0 });
      }
      await playClicksAt(clicks);
    }
    taps.current = [];
    setState(mode);
    timers.current.push(setTimeout(() => (mode === 'tapping' ? finishTapping() : stop()), (seconds + 0.3) * 1000));
    const step = () => {
      setNow(ctx.currentTime - zero.current);
      frame.current = requestAnimationFrame(step);
    };
    step();
  }

  function tap() {
    const ctx = ctxRef.current;
    if (!ctx) return;
    taps.current.push(ctx.currentTime - zero.current);
  }

  function finishTapping() {
    const found = beatFromTaps(taps.current);
    stop();
    if (!found) {
      setMessage('Tap at least 4 times, once on every beat, to set the tempo.');
      return;
    }
    setBpm(Math.round(found.bpm * 10) / 10);
    setFirstBeat(Math.max(0, found.firstBeat));
    setMessage(
      `You tapped ${Math.round(found.bpm)} beats per minute, with bar 1 at your first tap. Press “Play with clicks” to check.`,
    );
  }

  // Space taps while tapping.
  const tapRef = useRef(tap);
  tapRef.current = tap;
  useEffect(() => {
    if (state !== 'tapping') return;
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat) return;
      e.preventDefault();
      tapRef.current();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [state]);

  function detect() {
    if (!detected) {
      setMessage('The app could not find a beat on its own. Tap along to set it.');
      return;
    }
    setBpm(detected.bpm);
    setFirstBeat(detected.firstBeat);
    setMessage(`The app’s guess: ${Math.round(detected.bpm)} beats per minute. Press “Play with clicks” to check it.`);
  }

  // The picture: sung notes as blocks, with a line on every beat and a thicker one on every bar.
  const pitches = analysis.pitches.filter((p): p is number => p !== null);
  const low = Math.min(...pitches, 60) - 1;
  const high = Math.max(...pitches, 60) + 1;
  const H = 120;
  const y = (p: number) => H - ((p - low) / (high - low)) * H;
  // The sung pitch as a line, broken where nothing was sung: no notes are written yet.
  let voicePath = '';
  let drawing = false;
  analysis.frames.forEach((f, i) => {
    const p = analysis.pitches[i];
    if (p === null) {
      drawing = false;
      return;
    }
    voicePath += `${drawing ? 'L' : 'M'}${f.time.toFixed(3)} ${y(p).toFixed(1)}`;
    drawing = true;
  });
  const lines: { x: number; bar: boolean }[] = [];
  for (let k = Math.ceil(-firstBeat / beat); firstBeat + k * beat < seconds && lines.length < 2000; k++) {
    lines.push({ x: firstBeat + k * beat, bar: ((k % beatsPerBar) + beatsPerBar) % beatsPerBar === 0 });
  }

  return (
    <section className="panel" aria-labelledby="tempo-heading" data-tour="tempo">
      <h2 id="tempo-heading">Step 2: Find the beat</h2>
      <p className="muted">
        The notes are placed on a grid of beats, so the grid has to match your singing. Tap along on the beat while
        your recording plays, or let the app detect it. Then check by listening with clicks: they should land on your
        beat, with the high click on the first beat of each bar.
      </p>
      <div className="toolbar">
        {state === 'tapping' ? (
          <>
            <button className="primary big-tap" onPointerDown={tap}>
              👆 Tap (or press Space)
            </button>
            <button onClick={finishTapping}>■ Done tapping</button>
          </>
        ) : (
          <button className="primary" disabled={state !== 'off'} onClick={() => void start('tapping')}>
            👆 Tap along
          </button>
        )}
        <button disabled={state !== 'off'} onClick={detect}>
          ✨ Detect automatically
        </button>
        {state === 'checking' ? (
          <button onClick={stop}>■ Stop</button>
        ) : (
          <button disabled={state !== 'off'} onClick={() => void start('checking')}>
            ▶ Play with clicks
          </button>
        )}
      </div>
      {state === 'tapping' && (
        <p className="typing-help" role="status">
          Tap once on every beat, like tapping your foot. Your first tap marks the start of bar 1, so start on the
          first strong beat of the tune.
        </p>
      )}
      {message && state === 'off' && (
        <p className="typing-help" role="status">
          {message}
        </p>
      )}
      <div className="fields">
        <label>
          Beats per minute
          <input
            type="number"
            min={30}
            max={300}
            step={0.1}
            value={bpm}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (v >= 30 && v <= 300) setBpm(v);
            }}
          />
        </label>
        <label>
          Beats per bar
          <select
            value={ts.join('/')}
            onChange={(e) => {
              const [a, b] = e.target.value.split('/').map(Number);
              setTs([a, b]);
            }}
          >
            {TIME_SIGNATURES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="toolbar">
        <button disabled={bpm * 2 > 300} onClick={() => setBpm(Math.round(bpm * 20) / 10)}>
          Twice as fast
        </button>
        <button disabled={bpm / 2 < 30} onClick={() => setBpm(Math.round(bpm * 5) / 10)}>
          Half as fast
        </button>
        <span className="muted">Bar 1 starts at {firstBeat.toFixed(2)} s:</span>
        <button onClick={() => setFirstBeat(Math.max(0, firstBeat - beat))}>◀ a beat earlier</button>
        <button onClick={() => setFirstBeat(firstBeat + beat)}>a beat later ▶</button>
        <button className="quiet" onClick={() => setFirstBeat(Math.max(0, firstBeat - 0.03))}>
          nudge ◀
        </button>
        <button className="quiet" onClick={() => setFirstBeat(firstBeat + 0.03)}>
          nudge ▶
        </button>
      </div>
      <svg
        className="beat-view"
        viewBox={`0 0 ${seconds} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Your voice's pitch over time, with a line on every beat"
      >
        {lines.map((l, i) => (
          <line key={i} x1={l.x} x2={l.x} y1={0} y2={H} className={l.bar ? 'bar-line' : 'beat-line'} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={voicePath} className="voice-line" vectorEffect="non-scaling-stroke" />
        {now !== null && <line x1={now} x2={now} y1={0} y2={H} className="now-line" vectorEffect="non-scaling-stroke" />}
      </svg>
      <p className="muted hint">
        The wavy line is your voice (higher up is a higher pitch); thin lines are beats and thick lines are bars.
        When the beat is right, most changes of pitch happen on a line (or halfway between two).
      </p>
      <div className="toolbar">
        <button className="quiet" onClick={onBack}>
          ← Back
        </button>
        <button className="primary" disabled={state !== 'off'} onClick={onNext}>
          Next: write the notes →
        </button>
      </div>
      <p className="muted hint">The notes are written only once the beat is set, and written again if you come back and change it. This replaces the melody of this part; Undo brings it back.</p>
    </section>
  );
}
