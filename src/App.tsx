import { useCallback, useEffect, useState } from 'react';
import { createSong, type Song } from './song/model';
import { deleteSong, listSongs, loadSong, saveSong, type SongSummary } from './song/storage';
import { songFromFileText } from './song/file';
import { BACKUP_EXTENSION, makeBackup } from './song/backup';
import { loadRecordings } from './song/storage';
import { saveFile } from './song/save';
import { desktop, type TrashedSong } from './desktop';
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
  const [notice, setNotice] = useState<string | null>(null);
  const [trash, setTrash] = useState<TrashedSong[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  const [openRequest, setOpenRequest] = useState<{ workspace: string | null; n: number } | undefined>(undefined);
  const pc = desktop();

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

  const refresh = useCallback(async () => {
    setSongs(await listSongs());
    const app = desktop();
    if (app) setTrash(await app.listTrash());
  }, []);

  useEffect(() => {
    refresh().catch((e) => setError(String(e)));
    desktop()
      ?.dataFolder()
      .then(setFolder)
      .catch(() => {});
  }, [refresh]);

  // In the PC app, Truly can add, change, delete and show songs.
  const currentId = current?.id ?? null;
  useEffect(() => {
    const app = desktop();
    if (!app) return;
    const stopChanged = app.onSongsChanged((ids) => {
      refresh().catch(() => {});
      if (currentId && ids.includes(currentId)) {
        loadSong(currentId)
          .then((song) => {
            if (!song) {
              setCurrent(null);
              setNotice('Truly moved that song to the Trash. It can be brought back from the Trash list below.');
            }
          })
          .catch(() => {});
      }
    });
    const stopOpen = app.onOpenSong((id, workspace) => {
      loadSong(id)
        .then((song) => {
          if (!song) return;
          if (currentId !== id) setCurrent(song);
          setOpenRequest((r) => ({ workspace, n: (r?.n ?? 0) + 1 }));
        })
        .catch(() => {});
    });
    return () => {
      stopChanged();
      stopOpen();
    };
  }, [currentId, refresh]);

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
    setNotice(null);
    try {
      const text = await file.text();
      if (pc && text.includes('"sparkCatcherBackup"')) {
        // An "all songs" file from the browser version.
        const report = await pc.importText(text);
        await refresh();
        setNotice(
          `Brought in ${report.added.length} song${report.added.length === 1 ? '' : 's'}.` +
            (report.skipped.length ? ` ${report.skipped.length} ${report.skipped.length === 1 ? 'was' : 'were'} already here and left as they are.` : ''),
        );
        return;
      }
      const song = songFromFileText(text);
      setCurrent(await saveSong(song));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Browser version: every song and recording in one file, to bring into the PC app. */
  async function saveAll() {
    setError(null);
    try {
      const all = [];
      const recordings = [];
      for (const s of await listSongs()) {
        const song = await loadSong(s.id);
        if (!song) continue;
        all.push(song);
        recordings.push(...(await loadRecordings(s.id)));
      }
      await saveFile('all-my-songs' + BACKUP_EXTENSION, new Blob([makeBackup(all, recordings)], { type: 'application/json' }));
      setNotice(`Saved ${all.length} song${all.length === 1 ? '' : 's'} in one file. Open it in Spark Catcher Studio on your PC with “Open song file…”.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function restore(item: TrashedSong) {
    setError(null);
    try {
      await pc?.restoreSong(item.id);
      await refresh();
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
        <SongEditor key={current.id} initial={current} onClose={close} openRequest={openRequest} />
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
          {!pc && (
            <button className="quiet" onClick={saveAll} title="Every song and recording in one file, to open in the Spark Catcher Studio PC app">
              Save all songs (for the PC app)
            </button>
          )}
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
        {notice && <p role="status">{notice}</p>}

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
                    {pc ? 'Move to the Trash?' : 'Delete for good?'}
                    <button className="danger" onClick={() => remove(s)}>
                      {pc ? 'Yes, move it' : 'Yes, delete'}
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
        {pc && trash.length > 0 && (
          <>
            <h2>Trash</h2>
            <ul className="song-list">
              {trash.map((t) => (
                <li key={t.id + t.deletedAt}>
                  <span>{t.title || 'Untitled song'}</span>
                  <span className="muted">deleted {new Date(t.deletedAt).toLocaleString()}</span>
                  <button className="quiet" aria-label={`Bring back ${t.title}`} onClick={() => restore(t)}>
                    Bring back
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {pc && folder && (
          <p className="muted">
            Your songs are saved as files in {folder}.{' '}
            <button className="link" onClick={() => void pc.openDataFolder()}>
              Open the folder
            </button>
          </p>
        )}
        {showFeedback && <Feedback onClose={() => setShowFeedback(false)} />}
      </main>
      <div>{tour}</div>
    </>
  );
}
