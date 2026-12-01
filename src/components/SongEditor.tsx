import { useEffect, useRef, useState } from 'react';
import { SECTION_TYPES, type SectionType, type Song } from '../song/model';
import {
  addSection,
  appendToForm,
  moveInForm,
  removeFromForm,
  removeSection,
  renameSong,
  totalBars,
  updateMeta,
  updateSection,
} from '../song/edit';
import { saveSong } from '../song/storage';
import { downloadSong } from '../song/file';
import { KEYS } from '../song/keys';

const AUTOSAVE_DELAY_MS = 600;

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';

/**
 * The song screen for M0: song details, sections and song order.
 * The melody, chord and lyric editors arrive in Milestone 1.
 */
export function SongEditor({ initial, onClose }: { initial: Song; onClose: () => void }) {
  const [song, setSong] = useState(initial);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [newType, setNewType] = useState<SectionType>('bridge');
  const firstRender = useRef(true);

  // Save automatically shortly after each change.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaveState('unsaved');
    const timer = setTimeout(() => {
      setSaveState('saving');
      saveSong(song)
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('error'));
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [song]);

  async function closeEditor() {
    if (saveState !== 'saved') await saveSong(song);
    onClose();
  }

  const sectionName = (id: string) => song.sections.find((s) => s.id === id)?.name ?? '?';

  return (
    <main className="editor">
      <header className="editor-header">
        <button className="quiet" onClick={closeEditor}>
          ← All songs
        </button>
        <input
          className="title-input"
          aria-label="Song title"
          value={song.title}
          onChange={(e) => setSong(renameSong(song, e.target.value))}
        />
        <span className={`save-state ${saveState}`} role="status">
          {saveState === 'saved' && 'Saved'}
          {saveState === 'saving' && 'Saving…'}
          {saveState === 'unsaved' && 'Unsaved changes'}
          {saveState === 'error' && 'Could not save. Download a copy to be safe.'}
        </span>
        <button onClick={() => downloadSong(song)}>Download song file</button>
      </header>

      <section className="panel" aria-labelledby="details-heading">
        <h2 id="details-heading">Song details</h2>
        <div className="fields">
          <label>
            Tempo (beats per minute)
            <input
              type="number"
              min={20}
              max={400}
              value={song.meta.tempo}
              onChange={(e) => {
                const tempo = Number(e.target.value);
                if (tempo >= 20 && tempo <= 400) setSong(updateMeta(song, { tempo }));
              }}
            />
          </label>
          <label>
            Key
            <select
              value={song.meta.key}
              onChange={(e) => setSong(updateMeta(song, { key: e.target.value }))}
            >
              <option value="">Not chosen yet</option>
              {KEYS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Time signature
            <select
              value={song.meta.timeSignature.join('/')}
              onChange={(e) => {
                const [a, b] = e.target.value.split('/').map(Number);
                setSong(updateMeta(song, { timeSignature: [a, b] }));
              }}
            >
              {['4/4', '3/4', '6/8', '2/4', '12/8'].map((ts) => (
                <option key={ts}>{ts}</option>
              ))}
            </select>
          </label>
          <label>
            Genre
            <select
              value={song.meta.genre}
              onChange={(e) => setSong(updateMeta(song, { genre: e.target.value }))}
            >
              {['pop', 'rock', 'folk', 'singer-songwriter'].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="panel" aria-labelledby="sections-heading">
        <h2 id="sections-heading">Sections</h2>
        <p className="muted">
          Each section is written once. Use “Play again” to repeat it in the song order.
        </p>
        <ul className="sections">
          {song.sections.map((s) => (
            <li key={s.id}>
              <input
                aria-label="Section name"
                value={s.name}
                onChange={(e) => setSong(updateSection(song, s.id, { name: e.target.value }))}
              />
              <select
                aria-label="Section type"
                value={s.type}
                onChange={(e) =>
                  setSong(updateSection(song, s.id, { type: e.target.value as SectionType }))
                }
              >
                {SECTION_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <label className="inline">
                Bars
                <input
                  type="number"
                  min={1}
                  max={256}
                  value={s.bars}
                  onChange={(e) => {
                    const bars = Number(e.target.value);
                    if (Number.isInteger(bars) && bars >= 1 && bars <= 256) {
                      setSong(updateSection(song, s.id, { bars }));
                    }
                  }}
                />
              </label>
              <button onClick={() => setSong(appendToForm(song, s.id))}>Play again</button>
              <button
                className="quiet"
                aria-label={`Remove ${s.name}`}
                onClick={() => setSong(removeSection(song, s.id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <div className="add-section">
          <select
            aria-label="New section type"
            value={newType}
            onChange={(e) => setNewType(e.target.value as SectionType)}
          >
            {SECTION_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button onClick={() => setSong(addSection(song, newType))}>Add section</button>
        </div>
      </section>

      <section className="panel" aria-labelledby="form-heading">
        <h2 id="form-heading">Song order</h2>
        <p className="muted">
          {song.form.length} parts, {totalBars(song)} bars in total.
        </p>
        <ol className="form">
          {song.form.map((id, i) => (
            <li key={`${id}-${i}`}>
              <span>{sectionName(id)}</span>
              <button
                className="quiet"
                aria-label="Move earlier"
                disabled={i === 0}
                onClick={() => setSong(moveInForm(song, i, -1))}
              >
                ↑
              </button>
              <button
                className="quiet"
                aria-label="Move later"
                disabled={i === song.form.length - 1}
                onClick={() => setSong(moveInForm(song, i, 1))}
              >
                ↓
              </button>
              <button
                className="quiet"
                aria-label="Remove from song order"
                onClick={() => setSong(removeFromForm(song, i))}
              >
                ✕
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel coming-soon">
        <h2>Melody, chords and lyrics</h2>
        <p className="muted">
          The editors for melody, chords and lyrics come in the next milestone.
        </p>
      </section>
    </main>
  );
}
