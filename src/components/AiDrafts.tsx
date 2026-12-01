import { useState } from 'react';
import { draftLines, DraftError, loadApiKey, saveApiKey } from '../lyrics/drafts';

/**
 * Optional: ask Claude for a few draft lines, using the songwriter's own
 * API key (kept only in this browser). Each draft can be added to the lyrics.
 */
export function AiDrafts({
  sectionName,
  lines,
  onAdd,
}: {
  sectionName: string;
  lines: string[];
  onAdd: (line: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [apiKey, setApiKey] = useState(loadApiKey);
  const [topic, setTopic] = useState('');
  const [syllables, setSyllables] = useState<number | ''>('');
  const [rhymeWith, setRhymeWith] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      setDrafts(
        await draftLines(apiKey.trim(), {
          topic,
          sectionName,
          lines,
          syllables: syllables === '' ? 0 : syllables,
          rhymeWith,
          count: 4,
        }),
      );
    } catch (e) {
      setError(e instanceof DraftError ? e.message : 'Something went wrong asking for lines. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="toolbar">
        <button className="quiet" onClick={() => setOpen(true)}>
          Draft lines with AI (optional)…
        </button>
      </div>
    );
  }

  return (
    <div className="ai-drafts">
      <h3>Draft lines with AI</h3>
      <p className="muted hint">
        Uses your own Anthropic API key (from console.anthropic.com), which may cost a little per request. The key is
        kept only in this browser and sent only to Anthropic. Drafts are ideas: change them to make them yours.
      </p>
      <div className="toolbar">
        <label className="inline">
          API key
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            size={24}
            placeholder="sk-ant-…"
            onChange={(e) => setApiKey(e.target.value)}
            onBlur={() => saveApiKey(apiKey.trim())}
          />
        </label>
        {apiKey && (
          <button
            className="quiet"
            onClick={() => {
              setApiKey('');
              saveApiKey('');
            }}
          >
            Forget key
          </button>
        )}
      </div>
      <div className="toolbar">
        <label className="inline">
          About
          <input value={topic} size={24} placeholder="what the song is about" onChange={(e) => setTopic(e.target.value)} />
        </label>
        <label className="inline">
          Syllables
          <input
            type="number"
            min={0}
            max={30}
            value={syllables}
            placeholder="any"
            style={{ width: '4em' }}
            onChange={(e) => setSyllables(e.target.value === '' ? '' : Math.max(0, Math.min(30, Number(e.target.value))))}
          />
        </label>
        <label className="inline">
          Rhymes with
          <input value={rhymeWith} size={10} placeholder="any word" onChange={(e) => setRhymeWith(e.target.value)} />
        </label>
        <button className="primary" disabled={!apiKey.trim() || busy} onClick={() => void ask()}>
          {busy ? 'Asking…' : drafts.length ? 'Ask again' : 'Suggest lines'}
        </button>
        <button className="quiet" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      {error && (
        <p className="typing-help" role="alert">
          {error}
        </p>
      )}
      {drafts.length > 0 && (
        <ul className="draft-lines" aria-label="Draft lines">
          {drafts.map((d, i) => (
            <li key={i}>
              <span>{d}</span>{' '}
              <button onClick={() => onAdd(d)}>Add</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
