import { useState } from 'react';
import { describeBrowser, EASE_LABELS, EMPTY_ANSWERS, feedbackReport, type FeedbackAnswers } from '../feedback/report';
import { saveFile } from '../song/save';

/**
 * A short feedback form for testers. It makes a plain-text report they can
 * copy into a message or save as a file; the app sends nothing itself.
 */
export function Feedback({ song, onClose }: { song?: string; onClose: () => void }) {
  const [a, setA] = useState<FeedbackAnswers>(EMPTY_ANSWERS);
  const [note, setNote] = useState<string | null>(null);
  const report = feedbackReport(a, { date: new Date(), browser: describeBrowser(navigator.userAgent), song });
  const text = (key: 'tried' | 'hard' | 'liked' | 'wish', label: string) => (
    <label className="feedback-question">
      {label}
      <textarea rows={2} value={a[key]} onChange={(e) => setA({ ...a, [key]: e.target.value })} />
    </label>
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(report);
      setNote('Copied. Paste it into a message to the person who sent you the app.');
    } catch {
      setNote('Copying is blocked here. Use “Save as text file” instead.');
    }
  }

  async function save() {
    try {
      await saveFile(`spark-catcher-feedback-${new Date().toISOString().slice(0, 10)}.txt`, new Blob([report], { type: 'text/plain' }));
      setNote('Saved. Send the file to the person who sent you the app.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The file could not be saved.');
    }
  }

  return (
    <section className="panel feedback" aria-labelledby="feedback-heading">
      <h2 id="feedback-heading">Send feedback</h2>
      <p className="muted hint">
        A few quick questions. Your answers stay on this computer until you copy or save them and send them yourself.
      </p>
      <fieldset className="feedback-question">
        <legend>How easy was it to use?</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="inline">
            <input type="radio" name="ease" checked={a.ease === n} onChange={() => setA({ ...a, ease: n })} />
            {EASE_LABELS[n]}
          </label>
        ))}
      </fieldset>
      <fieldset className="feedback-question">
        <legend>Did you finish a song draft?</legend>
        {(['yes', 'partly', 'no'] as const).map((f) => (
          <label key={f} className="inline">
            <input type="radio" name="finished" checked={a.finished === f} onChange={() => setA({ ...a, finished: f })} />
            {f[0].toUpperCase() + f.slice(1)}
          </label>
        ))}
      </fieldset>
      {text('tried', 'What did you try to do?')}
      {text('hard', 'Where did you get stuck, or what was confusing?')}
      {text('liked', 'What did you like?')}
      {text('wish', 'What do you wish it could do?')}
      <div className="toolbar">
        <button className="primary" onClick={() => void copy()}>
          Copy feedback
        </button>
        <button onClick={() => void save()}>Save as text file</button>
        <button className="quiet" onClick={onClose}>
          Close
        </button>
      </div>
      {note && (
        <p className="typing-help" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
