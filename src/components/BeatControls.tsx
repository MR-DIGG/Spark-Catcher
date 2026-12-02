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
  status,
  onBeat,
}: {
  take: Take;
  meta: SongMeta;
  /** A line about the notes placed last, such as how many were heard. */
  status: string | null;
  /** Places the notes on this beat: song tempo (quarter notes per minute), beats per bar and where bar 1 is. */
  onBeat: (tempo: number, timeSignature: [number, number], startAt: number) => void;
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

  // Place the notes again shortly after the beat changes (and straight away for a new recording).
  const beatRef = useRef(onBeat);
  beatRef.current = onBeat;
  const firstRun = useRef(true);
  useEffect(() => {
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
      tapRef.current();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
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
    <section className="panel beat-controls" aria-labelledby="beat-heading" data-tour="tempo">
      <h2 id="beat-heading">Speed and beat</h2>
      <p className="muted hint">
        The wavy line in the melody below is your voice; it stays put. Slide the speed until the bar and beat lines
        match your singing. The notes are placed again from your voice each time, so set the speed before fixing
        notes.
      </p>
      <div className="toolbar">
        <label className="inline speed-slider">
          Speed
          <input
            type="range"
            aria-label="Speed in beats per minute"
            min={MIN_BPM}
            max={MAX_BPM}
            step={0.5}
            value={bpm}
            onChange={(e) => setBpm(Number(e.target.value))}
          />
        </label>
        <input
          type="number"
          aria-label="Beats per minute"
          className="bpm-input"
          min={MIN_BPM}
          max={MAX_BPM}
          step={0.1}
          value={bpm}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= MIN_BPM && v <= MAX_BPM) setBpm(v);
          }}
        />
        <span className="muted">beats per minute</span>
        <label className="inline">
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
        <span className="muted">Move the grid:</span>
        <button onClick={() => setFirstBeat(firstBeat - beat)}>◀ a beat</button>
        <button onClick={() => setFirstBeat(firstBeat + beat)}>a beat ▶</button>
        <button className="quiet" onClick={() => setFirstBeat(firstBeat - 0.03)}>
          nudge ◀
        </button>
        <button className="quiet" onClick={() => setFirstBeat(firstBeat + 0.03)}>
          nudge ▶
        </button>
        <span className="muted">or</span>
        <button disabled={state !== 'off'} onClick={detect}>
          ✨ Detect
        </button>
        {state === 'tapping' ? (
          <>
            <button className="primary big-tap" onPointerDown={tap}>
              👆 Tap (or Space)
            </button>
            <button onClick={finishTapping}>■ Done tapping</button>
          </>
        ) : (
          <button disabled={state !== 'off'} onClick={() => void start('tapping')}>
            👆 Tap along
          </button>
        )}
        {state === 'checking' ? (
          <button onClick={stop}>■ Stop clicks</button>
        ) : (
          <button disabled={state !== 'off'} onClick={() => void start('checking')}>
            ▶ Voice with clicks
          </button>
        )}
      </div>
      {state === 'tapping' && (
        <p className="typing-help" role="status">
          Tap once on every beat, like tapping your foot, starting on the first strong beat of the tune.
        </p>
      )}
      {(message || status) && state === 'off' && (
        <p className="typing-help" role="status">
          {[message, status].filter(Boolean).join(' ')}
        </p>
      )}
    </section>
  );
}

function clampBpm(bpm: number): number {
  return Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));
}
