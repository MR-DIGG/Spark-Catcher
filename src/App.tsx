import { useCallback, useEffect, useState } from 'react';
import { createSong, type Song } from './song/model';
import { deleteSong, listSongs, loadSong, saveSong, type SongSummary } from './song/storage';
import { songFromFileText } from './song/file';
import { SongEditor } from './components/SongEditor';
import { ThemeToggle } from './components/ThemeToggle';
import { Feedback } from './components/Feedback';

/** The app has two screens: the song library and the editor for one song. */
export function App() {
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [current, setCurrent] = useState<Song | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);

  const refresh = useCallback(async () => setSongs(await listSongs()), []);

  useEffect(() => {
    refresh().catch((e) => setError(String(e)));
  }, [refresh]);

  async function newSong() {
    setError(null);
    setCurrent(await saveSong(createSong()));
  }

  async function open(id: string) {
    setError(null);
    try {
      const song = await loadSong(id);
      if (song) setCurrent(song);
      else setError('That song could not be found.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function importFile(file: File) {
    setError(null);
    try {
      const song = songFromFileText(await file.text());
      setCurrent(await saveSong(song));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(summary: SongSummary) {
    setConfirmingDelete(null);
    await deleteSong(summary.id);
    await refresh();
  }

  async function close() {
    setCurrent(null);
    await refresh();
  }

  if (current) {
    return <SongEditor key={current.id} initial={current} onClose={close} />;
  }

  return (
    <main className="library">
      <header className="library-header">
        <h1>Musicality</h1>
        <ThemeToggle />
      </header>
      <p className="tagline">Turn a song idea into a written song.</p>

      <div className="actions">
        <button className="primary" onClick={newSong}>
          New song
        </button>
        <button className="quiet" aria-pressed={showFeedback} onClick={() => setShowFeedback(!showFeedback)}>
          Send feedback
        </button>
        <label className="button">
          Open song file…
          <input
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importFile(file);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <h2>Your songs</h2>
      {songs.length === 0 ? (
        <p className="empty">No songs yet. Start one with “New song”.</p>
      ) : (
        <ul className="song-list">
          {songs.map((s) => (
            <li key={s.id}>
              <button className="link" onClick={() => open(s.id)}>
                {s.title || 'Untitled song'}
              </button>
              <span className="muted">{new Date(s.updatedAt).toLocaleString()}</span>
              {confirmingDelete === s.id ? (
                <span className="confirm-delete">
                  Delete for good?
                  <button className="danger" onClick={() => remove(s)}>
                    Yes, delete
                  </button>
                  <button className="quiet" onClick={() => setConfirmingDelete(null)}>
                    Keep
                  </button>
                </span>
              ) : (
                <button className="quiet" aria-label={`Delete ${s.title}`} onClick={() => setConfirmingDelete(s.id)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {showFeedback && <Feedback onClose={() => setShowFeedback(false)} />}
    </main>
  );
}
