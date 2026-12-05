import { useEffect, useRef, useState } from 'react';
import type { Section } from '../song/model';
import {
  decodeAudioFile,
  playRecording,
  startRecording,
  stopRecordingPlayback,
  type ActiveRecording,
  type Recording,
} from '../audio/recorder';
import { recordingSeconds, type Take } from '../song/takes';

/**
 * Capture: get the idea in. The songwriter sings or hums freely (no clicks,
 * no counting) or opens a voice memo. The beat is found in the next step.
 */
export function RecordStep({
  sections,
  sectionId,
  onSectionChange,
  take,
  onTake,
  onNext,
  onSkip,
}: {
  sections: Section[];
  sectionId: string | null;
  onSectionChange: (id: string) => void;
  take: Take | null;
  onTake: (rec: Recording) => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const [state, setState] = useState<'off' | 'recording' | 'working' | 'playing'>('off');
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const active = useRef<ActiveRecording | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopAll() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    active.current?.cancel();
    active.current = null;
    stopRecordingPlayback();
    setState('off');
  }
  useEffect(() => stopAll, []);

  async function record() {
    stopAll();
    setMessage(null);
    try {
      active.current = await startRecording();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
      return;
    }
    const started = performance.now();
    setElapsed(0);
    setState('recording');
    timer.current = setInterval(() => setElapsed((performance.now() - started) / 1000), 200);
  }

  async function finish() {
    const a = active.current;
    active.current = null;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (!a) return;
    setState('working');
    const rec = await a.stop();
    setState('off');
    if (recordingSeconds(rec) < 1) {
      setMessage('That recording was too short. Try again and sing for a few seconds.');
      return;
    }
    onTake(rec);
  }

  async function open(file: File) {
    stopAll();
    setMessage(null);
    setState('working');
    try {
      onTake(await decodeAudioFile(file));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
    setState('off');
  }

  function listen() {
    if (!take) return;
    stopAll();
    setState('playing');
    void playRecording(take.rec, 0, 1, () => setState('off'));
  }

  return (
    <section className="panel capture" aria-labelledby="record-heading" data-tour="record">
      <h2 id="record-heading">Capture: get your idea in</h2>
      <p className="muted">
        Sing, hum or play your idea the way you hear it. No clicks and no counting needed. A voice memo from your
        phone works too. Humming on “da” or “la” makes each note easiest to hear.
      </p>
      <div className="toolbar">
        <label className="inline">
          This is the
          <select value={sectionId ?? ''} onChange={(e) => onSectionChange(e.target.value)}>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="toolbar">
        {state === 'recording' ? (
          <button className="primary" onClick={() => void finish()}>
            ■ Stop ({elapsed.toFixed(0)} s)
          </button>
        ) : (
          <button className="primary" disabled={state === 'working'} onClick={() => void record()}>
            🎤 Record
          </button>
        )}
        <label className={`button${state !== 'off' ? ' disabled' : ''}`}>
          📂 Open a recording…
          <input
            type="file"
            accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg"
            hidden
            disabled={state !== 'off'}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void open(file);
              e.target.value = '';
            }}
          />
        </label>
        {take &&
          (state === 'playing' ? (
            <button onClick={stopAll}>■ Stop listening</button>
          ) : (
            <button disabled={state !== 'off'} onClick={listen}>
              ▶ Listen
            </button>
          ))}
      </div>
      {state === 'recording' && (
        <p className="typing-help" role="status">
          Recording… sing your idea, then press Stop.
        </p>
      )}
      {state === 'working' && (
        <p className="typing-help" role="status">
          Getting the recording ready…
        </p>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
      {take ? (
        <p role="status">
          Recording ready: {recordingSeconds(take.rec).toFixed(1)} seconds. Recording again or opening another file
          replaces it.
        </p>
      ) : (
        <p className="muted">No recording yet for this part.</p>
      )}
      <div className="toolbar">
        <button className="primary" disabled={!take || state !== 'off'} onClick={onNext}>
          Next: see the melody →
        </button>
        <button className="quiet" onClick={onSkip}>
          Skip: I’ll write the notes by hand
        </button>
      </div>
    </section>
  );
}
