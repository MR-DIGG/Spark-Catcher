import { useCallback, useEffect, useState } from 'react';
import { createSong, type Song } from './song/model';
import { deleteSong, listSongs, loadSong, saveSong, type SongSummary } from './song/storage';
import { songFromFileText } from './song/file';
import { SongEditor } from './components/SongEditor';
import { ThemeToggle } from './components/ThemeToggle';
import { Feedback } from './components/Feedback';
import { Tour } from './tour/Tour';
import { markTourSeen, OPEN_TOUR_EVENT, tourSeen } from './tour/steps';

/** The app has two screens: the song library and the editor for one song. */
export function App() {
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [current, setCurrent] = useState<Song | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const [touring, setTouring] = useState(() => !tourSeen());

  useEffect(() => {
    const open = () => setTouring(true);
    window.addEventListener(OPEN_TOUR_EVENT, open);
    return () => window.removeEventListener(OPEN_TOUR_EVENT, open);
  }, []);

  const closeTour = useCallback(() => {
    markTourSeen();
    setTouring(false);
  }, []);
  const tour = touring && <Tour onClose={closeTour} />;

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
    return (
      <>
        <SongEditor key={current.id} initial={current} onClose={close} />
        {/* The tutorial sits in the same place on both screens, so it keeps its step when the screen changes. */}
        <div>{tour}</div>
      </>
    );
  }

  return (
    <>
      <main className="library">
        <header className="library-header">
          <h1>
            Spark Catcher <span className="brand-word">Studio</span>
          </h1>
          <ThemeToggle />
        </header>
        <p className="tagline">Turn a song idea into a written song.</p>

        <div className="actions">
          <button className="primary" data-tour="new-song" onClick={newSong}>
            New song
          </button>
          <button className="quiet" aria-pressed={showFeedback} onClick={() => setShowFeedback(!showFeedback)}>
            Send feedback
          </button>
          <button className="quiet" onClick={() => setTouring(true)}>
            Tutorial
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
      <div>{tour}</div>
    </>
  );
}
