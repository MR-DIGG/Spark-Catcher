import { useEffect, useRef, useState } from 'react';
import { SECTION_TYPES, type SectionType, type Song } from '../song/model';
import { record, redo, startHistory, undo } from '../song/history';
import { sectionLength, ticksPerBar, trimToLength } from '../song/melody';
import { MelodyEditor } from './MelodyEditor';
import { ThemeToggle } from './ThemeToggle';
import { ChordEditor } from './ChordEditor';
import { downloadMidi } from '../song/midi';
import { songToMusicXml } from '../song/musicxml';
import { songToChordPro } from '../song/chordpro';
import { saveFile } from '../song/save';
import { LeadSheet } from './LeadSheet';
import { LyricsEditor } from './LyricsEditor';
import { SongPlayer } from './SongPlayer';
import { Feedback } from './Feedback';
import { OPEN_TOUR_EVENT } from '../tour/steps';
import { applyFormTemplate, FORM_TEMPLATES, suggestSection } from '../song/form';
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
import { loadRecordings, saveRecording, saveSong } from '../song/storage';
import { RecordStep } from './RecordStep';
import { TempoStep } from './TempoStep';
import { analyseRecording, type Take } from '../song/takes';
import { transcribe } from '../song/transcribe';
import { startBeforeFirstNote } from '../song/tempo';
import { TICKS_PER_BEAT } from '../song/model';
import type { Recording } from '../audio/recorder';
import { downloadSong, fileBaseFor } from '../song/file';
import { KEYS } from '../song/keys';
import { guessKey } from '../music/harmony';

const AUTOSAVE_DELAY_MS = 600;

/** The steps of writing a song, in the order they usually happen. */
const STEPS = [
  { id: 'record', label: 'Record' },
  { id: 'tempo', label: 'Beat' },
  { id: 'melody', label: 'Melody' },
  { id: 'details', label: 'Key & details' },
  { id: 'chords', label: 'Chords' },
  { id: 'lyrics', label: 'Lyrics' },
  { id: 'song', label: 'Song shape' },
] as const;
type Step = (typeof STEPS)[number]['id'];

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';

/**
 * The song screen: song details, sections, song order and the melody editor.
 * Every change can be undone; changes save automatically.
 */
export function SongEditor({ initial, onClose }: { initial: Song; onClose: () => void }) {
  const [history, setHistory] = useState(() => startHistory(initial));
  const song = history.present;
  const setSong = (next: Song) => setHistory((h) => record(h, next));
  const [fileError, setFileError] = useState<string | null>(null);
  const [keyNote, setKeyNote] = useState<string | null>(null);
  const [showSheet, setShowSheet] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [templateIndex, setTemplateIndex] = useState(0);
  const [ideaSeeds, setIdeaSeeds] = useState<Record<string, number>>({});
  const [ideaNote, setIdeaNote] = useState<string | null>(null);

  function suggestIdeas(id: string) {
    const seed = (ideaSeeds[id] ?? 0) + 1;
    setIdeaSeeds({ ...ideaSeeds, [id]: seed });
    const idea = suggestSection(song, id, seed);
    if (!idea) return;
    setSong(updateSection(song, id, { melody: idea.melody, chords: idea.chords }));
    const name = song.sections.find((s) => s.id === id)?.name ?? 'section';
    setIdeaNote(`${name}: ${idea.description} Press “Suggest ideas” again for another idea, or Undo to go back.`);
    setActiveId(id);
  }
  function saving(p: Promise<void>) {
    setFileError(null);
    p.catch((e: unknown) => setFileError(e instanceof Error ? e.message : String(e)));
  }
  const [activeId, setActiveId] = useState<string | null>(initial.sections[0]?.id ?? null);
  const active = song.sections.find((s) => s.id === activeId) ?? null;
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [newType, setNewType] = useState<SectionType>('bridge');
  const firstRender = useRef(true);
  // A new song starts at recording; a song with notes opens on the melody.
  const [step, setStep] = useState<Step>(() => (initial.sections.some((s) => s.melody.length > 0) ? 'melody' : 'record'));
  const [takes, setTakes] = useState<Record<string, Take>>({});
  const [melodyNotice, setMelodyNotice] = useState<string | null>(null);
  const take = activeId ? (takes[activeId] ?? null) : null;
  const stepIndex = STEPS.findIndex((x) => x.id === step);
  /** True when a part's notes were written from a recording on its beat: tempo is then set in step 2. */
  const beatFromRecording = Object.values(takes).some((t) => t.startAt !== null);

  // Recordings are kept in the browser with the song.
  useEffect(() => {
    loadRecordings(initial.id)
      .then((all) =>
        setTakes(Object.fromEntries(all.map((r) => [r.sectionId, { rec: { samples: r.samples, sampleRate: r.sampleRate }, startAt: r.startAt }]))),
      )
      .catch(() => {});
  }, [initial.id]);

  function keepTake(sectionId: string, t: Take) {
    setTakes((all) => ({ ...all, [sectionId]: t }));
    saveRecording({ sectionId, songId: song.id, samples: t.rec.samples, sampleRate: t.rec.sampleRate, startAt: t.startAt }).catch(() =>
      setFileError('The recording could not be kept in this browser. It works until you close the song.'),
    );
  }

  /** The beat as set in step 2, applied (notes rewritten) when leaving that step. */
  const pendingBeat = useRef<{ tempo: number; timeSignature: [number, number]; startAt: number } | null>(null);

  function goTo(next: Step) {
    setMelodyNotice(null);
    const beat = pendingBeat.current;
    pendingBeat.current = null;
    // Leaving the beat step (except back to recording) writes the notes on that beat,
    // and rewrites them whenever the tempo, beats per bar or bar 1 changed.
    if (step === 'tempo' && next !== 'record' && beat && take) {
      const changed =
        take.startAt === null ||
        Math.abs(take.startAt - beat.startAt) > 1e-6 ||
        beat.tempo !== song.meta.tempo ||
        beat.timeSignature.join('/') !== song.meta.timeSignature.join('/');
      if (changed) applyBeat(beat.tempo, beat.timeSignature, beat.startAt);
    }
    setStep(next);
    window.scrollTo?.({ top: 0 });
  }

  /** After the beat is found: sets the tempo, writes the notes into the section, and guesses the key. */
  function applyBeat(tempo: number, timeSignature: [number, number], tappedStart: number) {
    if (!active || !take) return;
    const meta = { ...song.meta, tempo, timeSignature };
    const barTicks = ticksPerBar(meta);
    // Never cut off the start of the clip: notes sung before bar 1 move bar 1 back by whole bars.
    const beatSeconds = 60 / tempo;
    const startAt = startBeforeFirstNote(
      tappedStart,
      analyseRecording(take.rec).notes[0]?.start,
      (barTicks / TICKS_PER_BEAT) * beatSeconds,
      beatSeconds / 8,
    );
    keepTake(active.id, { ...take, startAt });
    const all = transcribe(analyseRecording(take.rec).frames, { tempo, startAt, grid: TICKS_PER_BEAT / 4, length: 256 * barTicks });
    const lastEnd = Math.max(0, ...all.notes.map((n) => n.tick + n.dur));
    const bars = Math.min(256, Math.max(1, Math.ceil(lastEnd / barTicks)));
    let next = updateMeta(song, { tempo, timeSignature });
    next = updateSection(next, active.id, {
      bars,
      melody: all.notes,
      chords: trimToLength(active.chords, bars * barTicks),
    });
    let keyText = '';
    if (!song.meta.key && all.notes.length) {
      const guesses = guessKey(next.sections.flatMap((s) => s.melody));
      if (guesses.length) {
        next = updateMeta(next, { key: guesses[0].name });
        keyText = ` Your tune sounds like ${guesses[0].name}; you can change the key in step 4.`;
      }
    }
    setSong(next);
    setMelodyNotice(
      all.notes.length
        ? `Heard ${all.notes.length} notes over ${bars} bars.${keyText} Pink notes are ones the app is unsure of. Play your voice and the notes together to check them. Undo goes back.`
        : 'No notes were heard. Try recording again a little louder, humming on “da” or “la”.',
    );
  }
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

  // Undo and redo with the usual keyboard shortcuts, except while typing in a text box.
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        setHistory(undo);
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        setHistory(redo);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function closeEditor() {
    if (saveState !== 'saved') await saveSong(song);
    onClose();
  }

  const sectionName = (id: string) => song.sections.find((s) => s.id === id)?.name ?? '?';

  return (
    <main className="editor">
      <header className="editor-header" data-tour="header">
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
        <button
          className="quiet"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={history.past.length === 0}
          onClick={() => setHistory(undo)}
        >
          ↶ Undo
        </button>
        <button
          className="quiet"
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          disabled={history.future.length === 0}
          onClick={() => setHistory(redo)}
        >
          ↷ Redo
        </button>
        <button onClick={() => saving(downloadSong(song))}>Download song file</button>
        <button onClick={() => saving(downloadMidi(song, fileBaseFor(song)))}>Export MIDI</button>
        <button aria-pressed={showSheet} onClick={() => setShowSheet(!showSheet)}>
          View lead sheet
        </button>
        <button
          title="Lead sheet for MuseScore and other notation programs"
          onClick={() =>
            saving(
              saveFile(
                `${fileBaseFor(song)}.musicxml`,
                new Blob([songToMusicXml(song)], { type: 'application/vnd.recordare.musicxml+xml' }),
              ),
            )
          }
        >
          Export lead sheet (MusicXML)
        </button>
        <button
          title="Lyrics with chords, for songbook and guitar apps"
          onClick={() =>
            saving(saveFile(`${fileBaseFor(song)}-chordpro.txt`, new Blob([songToChordPro(song)], { type: 'text/plain' })))
          }
        >
          Export ChordPro
        </button>
        <button className="quiet" aria-pressed={showFeedback} onClick={() => setShowFeedback(!showFeedback)}>
          Send feedback
        </button>
        <button className="quiet" onClick={() => window.dispatchEvent(new Event(OPEN_TOUR_EVENT))}>
          Tutorial
        </button>
        <ThemeToggle />
      </header>
      {fileError && (
        <p className="error" role="alert">
          {fileError}
        </p>
      )}
      {showSheet && <LeadSheet song={song} onClose={() => setShowSheet(false)} />}
      {showFeedback && (
        <Feedback
          song={`${song.sections.length} sections, ${totalBars(song)} bars in the song order, ${song.sections.filter((x) => x.melody.length).length} with melody, ${song.sections.filter((x) => x.lyrics.some((l) => l.trim())).length} with lyrics`}
          onClose={() => setShowFeedback(false)}
        />
      )}

      <nav className="steps" aria-label="Steps" data-tour="steps">
        {STEPS.map((x, i) => (
          <button
            key={x.id}
            data-tour={`step-${x.id}`}
            className={step === x.id ? 'primary' : 'quiet'}
            aria-current={step === x.id ? 'step' : undefined}
            disabled={x.id === 'tempo' && !take}
            title={x.id === 'tempo' && !take ? 'Record this part first' : ''}
            onClick={() => goTo(x.id)}
          >
            {i + 1}. {x.label}
          </button>
        ))}
      </nav>
      {(step === 'melody' || step === 'chords' || step === 'lyrics') && (
        <div className="toolbar section-picker">
          <label className="inline">
            Working on
            <select value={activeId ?? ''} onChange={(e) => setActiveId(e.target.value)}>
              {song.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <button className="quiet" onClick={() => goTo('song')}>
            Add or change parts (step 7)
          </button>
        </div>
      )}

      {step === 'record' && (
        <RecordStep
          sections={song.sections}
          sectionId={activeId}
          onSectionChange={setActiveId}
          take={take}
          onTake={(rec: Recording) => activeId && keepTake(activeId, { rec, startAt: null })}
          onNext={() => goTo('tempo')}
          onSkip={() => goTo('melody')}
        />
      )}

      {step === 'tempo' && take && (
        <TempoStep
          key={activeId}
          take={take}
          meta={song.meta}
          onChange={(tempo, timeSignature, startAt) => {
            pendingBeat.current = { tempo, timeSignature, startAt };
          }}
          onNext={() => goTo('melody')}
          onBack={() => goTo('record')}
        />
      )}

      {step === 'details' && (
        <section className="panel" aria-labelledby="details-heading" data-tour="details">
          <h2 id="details-heading">Step 4: Key and details</h2>
          <p className="muted">The app guesses the key from your tune. Change anything here if you like; the genre sets the style of the backing band.</p>
          <div className="fields">
            {beatFromRecording ? (
              <p className="muted">
                Tempo {song.meta.tempo} beats per minute, {song.meta.timeSignature.join('/')}: these come from your
                recording. Change them in step 2 (Beat) so the notes move with them.
              </p>
            ) : (
              <>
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
              </>
            )}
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
            {!beatFromRecording && (
              <>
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
              </>
            )}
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
          <div className="toolbar">
            <button
              onClick={() => {
                const guesses = guessKey(song.sections.flatMap((s) => s.melody));
                if (guesses.length === 0) {
                  setKeyNote('Add some melody notes first, then the app can guess the key from them.');
                  return;
                }
                setSong(updateMeta(song, { key: guesses[0].name }));
                setKeyNote(
                  `Your melody sounds most like ${guesses[0].name}. Other close fits: ${guesses[1].name}, ${guesses[2].name}. Undo goes back.`,
                );
              }}
            >
              Guess key from melody
            </button>
            {keyNote && (
              <span className="muted" role="status">
                {keyNote}
              </span>
            )}
          </div>
        </section>
      )}

      {step === 'song' && (
        <>
          <section className="panel" aria-labelledby="sections-heading" data-tour="sections">
            <h2 id="sections-heading">Step 7: Song shape</h2>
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
                          // Shortening a section drops notes past its new end.
                          const length = sectionLength({ bars }, song.meta);
                          setSong(updateSection(song, s.id, {
                              bars,
                              melody: trimToLength(s.melody, length),
                              chords: trimToLength(s.chords, length),
                            }));
                        }
                      }}
                    />
                  </label>
                  <button
                    onClick={() => {
                      setActiveId(s.id);
                      goTo('melody');
                    }}
                  >
                    Edit
                  </button>
                  <button onClick={() => setSong(appendToForm(song, s.id))}>Play again</button>
                  <button
                    disabled={s.locked}
                    title={s.locked ? 'Unlock the section to change it' : 'Make a melody and chords from the rest of the song'}
                    onClick={() => suggestIdeas(s.id)}
                  >
                    {ideaSeeds[s.id] ? 'Suggest again' : 'Suggest ideas'}
                  </button>
                  <label className="inline" title="A locked section is never changed by suggestions">
                    <input
                      type="checkbox"
                      checked={s.locked}
                      onChange={(e) => setSong(updateSection(song, s.id, { locked: e.target.checked }))}
                    />
                    Lock
                  </label>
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
            {ideaNote && (
              <p className="typing-help" role="status">
                {ideaNote}
              </p>
            )}
          </section>

          <section className="panel" aria-labelledby="form-heading" data-tour="form">
            <h2 id="form-heading">Song order</h2>
            <p className="muted">
              {song.form.length} parts, {totalBars(song)} bars in total.
            </p>
            <div className="toolbar">
              <label className="inline">
                Song form
                <select value={templateIndex} onChange={(e) => setTemplateIndex(Number(e.target.value))}>
                  {FORM_TEMPLATES.map((t, i) => (
                    <option key={t.name} value={i}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={() => setSong(applyFormTemplate(song, FORM_TEMPLATES[templateIndex]))}>Use this form</button>
            </div>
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
            <SongPlayer song={song} />
          </section>
        </>
      )}

      {!active && (step === 'melody' || step === 'chords' || step === 'lyrics') && (
        <section className="panel coming-soon">
          <p className="muted">This song has no parts yet. Add one in step 7.</p>
        </section>
      )}

      {active && step === 'melody' && take && take.startAt === null && (
        <section className="panel" data-tour="melody">
          <h2>Melody: {active.name}</h2>
          <p>
            This part has a recording, but its beat isn’t set yet. The notes are written once the beat is found, so
            they land in the right places.
          </p>
          <div className="toolbar">
            <button className="primary" onClick={() => goTo('tempo')}>
              Go to step 2: find the beat →
            </button>
          </div>
        </section>
      )}

      {active && step === 'melody' && !(take && take.startAt === null) && (
        <MelodyEditor
          key={active.id}
          section={active}
          meta={song.meta}
          take={take}
          notice={melodyNotice}
          beatKnown={beatFromRecording}
          onTake={(t) => keepTake(active.id, t)}
          onRecordStep={() => goTo('record')}
          onChangeNotes={(melody) => setHistory((h) => record(h, updateSection(h.present, active.id, { melody })))}
        />
      )}

      {active && step === 'chords' && (
        <ChordEditor
          section={active}
          meta={song.meta}
          onChangeChords={(chords) => setHistory((h) => record(h, updateSection(h.present, active.id, { chords })))}
        />
      )}

      {active && step === 'lyrics' && (
        <LyricsEditor
          section={active}
          meta={song.meta}
          onChangeLyrics={(lyrics) => setHistory((h) => record(h, updateSection(h.present, active.id, { lyrics })))}
          onChangeNotes={(melody) => setHistory((h) => record(h, updateSection(h.present, active.id, { melody })))}
        />
      )}

      {step !== 'record' && step !== 'tempo' && (
        <div className="toolbar step-nav">
          {stepIndex > 0 && (
            <button className="quiet" onClick={() => goTo(STEPS[stepIndex - 1].id === 'tempo' && !take ? 'record' : STEPS[stepIndex - 1].id)}>
              ← Back
            </button>
          )}
          {stepIndex < STEPS.length - 1 && (
            <button className="primary" onClick={() => goTo(STEPS[stepIndex + 1].id)}>
              Next: {STEPS[stepIndex + 1].label} →
            </button>
          )}
        </div>
      )}

    </main>
  );
}
