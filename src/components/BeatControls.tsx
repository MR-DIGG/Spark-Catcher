import { useEffect, useMemo, useRef, useState } from 'react';
import type { SongMeta } from '../song/model';
import { audioContext, playClicksAt, stopPlayback } from '../audio/player';
import { playRecording, stopRecordingPlayback } from '../audio/recorder';
import { analyseRecording, onsetsOf, recordingSeconds, type Take } from '../song/takes';
import { beatFromTaps, detectBeat } from '../song/tempo';

const TIME_SIGNATURES = ['4/4', '3/4', '6/8', '2/4', '12/8'];
const MIN_BPM = 40;
const MAX_BPM = 220;

/** The song tempo counts quarter notes; in 6/8 and 12/8 the beat you tap is an eighth note. */
const toSongTempo = (bpm: number, ts: [number, number]) => Math.round(bpm * (4 / ts[1]) * 10) / 10;
const fromSongTempo = (tempo: number, ts: [number, number]) => tempo * (ts[1] / 4);

/** How long the controls wait after the last change before the notes are placed again. */
const SETTLE_MS = 150;

/**
 * The beat grid over the recording, shown above the melody. The voice line
 * never moves; the speed slider stretches the grid of bars and beats under
 * it, and the notes are placed again from the voice to fit the new grid.
 */
export function BeatControls({
  take,
  meta,
  onBeat,
  onTimeSignature,
}: {
  take: Take;
  meta: SongMeta;
  /** Places the notes on this beat: song tempo (quarter notes per minute), beats per bar and where bar 1 is. */
  onBeat: (tempo: number, timeSignature: [number, number], startAt: number) => void;
  /** Changes only the beats per bar: the notes already placed stay as they are. */
  onTimeSignature: (timeSignature: [number, number]) => void;
}) {
  const analysis = useMemo(() => analyseRecording(take.rec), [take.rec]);
  const detected = useMemo(() => detectBeat(onsetsOf(analysis.notes)), [analysis]);
  const fresh = take.startAt === null;
  const [ts, setTs] = useState<[number, number]>(meta.timeSignature);
  const [bpm, setBpm] = useState(() =>
    !fresh ? fromSongTempo(meta.tempo, meta.timeSignature) : (detected?.bpm ?? fromSongTempo(meta.tempo, meta.timeSignature)),
  );
  const [firstBeat, setFirstBeat] = useState(() => take.startAt ?? detected?.firstBeat ?? analysis.notes[0]?.start ?? 0);
  const [state, setState] = useState<'off' | 'tapping' | 'checking'>('off');
  const [message, setMessage] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  /** Audio context time when recording time 0 is heard. */
  const zero = useRef(0);
  const ctxRef = useRef<AudioContext | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const seconds = recordingSeconds(take.rec);
  const beat = 60 / bpm;
  const beatsPerBar = ts[0];
  // In 6/8 and 12/8 the beat is an eighth note, so the speed range doubles.
  const minBpm = MIN_BPM * (ts[1] / 4);
  const maxBpm = MAX_BPM * (ts[1] / 4);

  // Place the notes again shortly after the beat changes (and straight away for a new recording).
  const beatRef = useRef(onBeat);
  beatRef.current = onBeat;
  const tsRef = useRef(onTimeSignature);
  tsRef.current = onTimeSignature;
  /** Set when only the time signature changed, so the notes are kept instead of placed again. */
  const tsOnly = useRef(false);
  const firstRun = useRef(true);
  useEffect(() => {
    if (tsOnly.current) {
      tsOnly.current = false;
      if (!firstRun.current) tsRef.current(ts);
      return;
    }
    const apply = () => beatRef.current(toSongTempo(bpm, ts), ts, firstBeat);
    if (firstRun.current) {
      firstRun.current = false;
      if (fresh) apply();
      return;
    }
    const timer = setTimeout(apply, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [bpm, ts, firstBeat]);

  function stop() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    stopRecordingPlayback();
    stopPlayback();
    setState('off');
  }
  useEffect(() => stop, []);

  /** Plays the recording from the start; with clicks, also a click on every beat. */
  async function start(mode: 'tapping' | 'checking') {
    stop();
    setMessage(null);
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
  }

  function tap() {
    const ctx = ctxRef.current;
    if (ctx) taps.current.push(ctx.currentTime - zero.current);
  }

  function finishTapping() {
    const found = beatFromTaps(taps.current);
    stop();
    if (!found) {
      setMessage('Tap at least 4 times, once on every beat, to set the speed.');
      return;
    }
    setBpm(clampBpm(Math.round(found.bpm * 10) / 10));
    setFirstBeat(found.firstBeat);
    setMessage(`You tapped ${Math.round(found.bpm)} beats per minute.`);
  }

  // Space taps while tapping.
  const tapRef = useRef(tap);
  tapRef.current = tap;
  useEffect(() => {
    if (state !== 'tapping') return;
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat) return;
      e.preventDefault();
      // Tapping owns the Space bar: it must not also start or stop playback.
      e.stopPropagation();
      tapRef.current();
    };
    window.addEventListener('keydown', down, { capture: true });
    return () => window.removeEventListener('keydown', down, { capture: true });
  }, [state]);

  function detect() {
    if (!detected) {
      setMessage('The app could not find a beat on its own. Use the slider or tap along.');
      return;
    }
    setBpm(clampBpm(detected.bpm));
    setFirstBeat(detected.firstBeat);
    setMessage(`The app’s guess: ${Math.round(detected.bpm)} beats per minute.`);
  }

  return (
    <div className="beat-strip" data-tour="tempo">
      <span className="strip-label" title="Slide until the bar and beat lines match your singing. Your voice line stays put; the notes are placed again.">
        Tempo
      </span>
      <input
        type="range"
        className="tempo-slider"
        aria-label="Speed in beats per minute"
        min={minBpm}
        max={maxBpm}
        step={0.5}
        value={bpm}
        onChange={(e) => setBpm(Number(e.target.value))}
      />
      <input
        type="number"
        aria-label="Beats per minute"
        className="bpm-input"
        min={minBpm}
        max={maxBpm}
        step={0.1}
        value={bpm}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (v >= minBpm && v <= maxBpm) setBpm(v);
        }}
      />
      <span className="muted">bpm</span>
      <select aria-label="Beats per bar" title="Beats per bar" value={ts.join('/')} onChange={(e) => {
        const [a, b] = e.target.value.split('/').map(Number);
        const next: [number, number] = [a, b];
        // Keep the same speed underneath, so every note stays where it is.
        tsOnly.current = true;
        setBpm(Math.round(fromSongTempo(toSongTempo(bpm, ts), next) * 10) / 10);
        setTs(next);
      }}>
        {TIME_SIGNATURES.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      <span className="strip-sep" />
      <span className="strip-label">Grid</span>
      <div className="segmented" role="group" aria-label="Move the grid">
        <button title="Move the grid a beat earlier" onClick={() => setFirstBeat(firstBeat - beat)}>
          ◀ beat
        </button>
        <button title="Nudge the grid a little earlier" onClick={() => setFirstBeat(firstBeat - 0.03)}>
          ‹
        </button>
        <button title="Nudge the grid a little later" onClick={() => setFirstBeat(firstBeat + 0.03)}>
          ›
        </button>
        <button title="Move the grid a beat later" onClick={() => setFirstBeat(firstBeat + beat)}>
          beat ▶
        </button>
      </div>
      <span className="strip-sep" />
      {state === 'tapping' ? (
        <>
          <button className="primary big-tap" onPointerDown={tap}>
            👆 Tap (or Space)
          </button>
          <button onClick={finishTapping}>■ Done</button>
        </>
      ) : state === 'checking' ? (
        <button onClick={stop}>■ Stop clicks</button>
      ) : (
        <details className="tool-pop drop">
          <summary className="chip">Find the beat ▾</summary>
          <div className="pop-panel">
            <button onClick={detect}>✨ Detect it for me</button>
            <button onClick={() => void start('tapping')}>👆 Tap along with my voice</button>
            <button onClick={() => void start('checking')}>▶ Play my voice with clicks</button>
          </div>
        </details>
      )}
      {state === 'tapping' && <span className="muted">Tap once on every beat, starting on the first strong beat.</span>}
      {message && state === 'off' && <span className="strip-message">{message}</span>}
    </div>
  );
}

function clampBpm(bpm: number): number {
  return Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));
}
