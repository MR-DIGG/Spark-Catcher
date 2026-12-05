import { useEffect, useRef, useState } from 'react';
import { SECTION_TYPES, type SectionType, type Note, type Song } from '../song/model';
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
import { loadRecordings, loadSong, saveRecording, saveSong } from '../song/storage';
import { RecordStep } from './RecordStep';
import { BeatControls } from './BeatControls';
import { analyseRecording, type Take } from '../song/takes';
import { transcribe } from '../song/transcribe';
import { startBeforeFirstNote } from '../song/tempo';
import { TICKS_PER_BEAT } from '../song/model';
import type { Recording } from '../audio/recorder';
import { downloadSong, fileBaseFor } from '../song/file';
import { KEYS } from '../song/keys';
import { guessKey } from '../music/harmony';
import { setKeyOwner } from '../keys';
import { desktop } from '../desktop';

const AUTOSAVE_DELAY_MS = 600;

/**
 * The workspaces of the studio. They can be opened in any order; the usual
 * path is capture, tune, harmony, words, arrange, then the sheet.
 */
const WORKSPACES = [
  { id: 'record', label: 'Capture', icon: '●', hint: 'Record or open your idea' },
  { id: 'melody', label: 'Tune', icon: '♪', hint: 'Turn your singing into notes' },
  { id: 'chords', label: 'Harmony', icon: '♯', hint: 'Pick a chord for each bar' },
  { id: 'lyrics', label: 'Words', icon: 'Aa', hint: 'Fit words to the tune' },
  { id: 'song', label: 'Arrange', icon: '▤', hint: 'Add parts and put them in order' },
  { id: 'sheet', label: 'Sheet', icon: '≡', hint: 'See, print and save the lead sheet' },
] as const;
type Workspace = (typeof WORKSPACES)[number]['id'];
const labelOf = (ws: Workspace) => WORKSPACES.find((w) => w.id === ws)?.label ?? '';

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';

/**
 * The song screen: song details, sections, song order and the melody editor.
 * Every change can be undone; changes save automatically.
 */
export function SongEditor({
  initial,
  onClose,
  openRequest,
}: {
  initial: Song;
  onClose: () => void;
  /** A workspace to show, asked for from outside (Truly's open_in_studio). `n` changes on each request. */
  openRequest?: { workspace: string | null; n: number };
}) {
  const [history, setHistory] = useState(() => startHistory(initial));
  const song = history.present;
  const setSong = (next: Song) => setHistory((h) => record(h, next));
  const [fileError, setFileError] = useState<string | null>(null);
  const [keyNote, setKeyNote] = useState<string | null>(null);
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
  const [main, setMain] = useState<Workspace>(() => (initial.sections.some((s) => s.melody.length > 0) ? 'melody' : 'record'));
  /** The second workspace in split view, or null for one pane. */
  const [side, setSide] = useState<Workspace | null>(null);
  /** Which pane gets the keyboard shortcuts in split view: the one last clicked. */
  const [keyPane, setKeyPane] = useState<'main' | 'side'>('main');
  const mainPane = useRef<HTMLDivElement>(null);
  const sidePane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setKeyOwner(side ? (keyPane === 'side' ? sidePane.current : mainPane.current) : null);
    return () => setKeyOwner(null);
  }, [side, keyPane]);
  const [takes, setTakes] = useState<Record<string, Take>>({});
  const [melodyNotice, setMelodyNotice] = useState<string | null>(null);
  const take = activeId ? (takes[activeId] ?? null) : null;
  /** True when a part's notes were written from a recording on its beat: tempo is then set in the melody step. */
  const beatFromRecording = Object.values(takes).some((t) => t.startAt !== null);

  // Recordings are kept in the browser with the song.
  useEffect(() => {
    loadRecordings(initial.id)
      .then((all) =>
        setTakes(Object.fromEntries(all.map((r) => [r.sectionId, { rec: { samples: r.samples, sampleRate: r.sampleRate }, startAt: r.startAt }]))),
      )
      .catch(() => {});
  }, [initial.id]);

  // In the PC app, Truly can change this song while it is open. Her change
  // comes in as one more step, so Undo takes it back like any other edit.
  const latest = useRef({ song, saveState });
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  latest.current = { song, saveState };
  useEffect(() => {
    const pc = desktop();
    if (!pc) return;
    const stopChanged = pc.onSongsChanged((ids) => {
      if (!ids.includes(initial.id)) return;
      loadSong(initial.id)
        .then((fresh) => {
          if (!fresh) return;
          setHistory((h) => record(h, fresh));
          return loadRecordings(initial.id).then((all) =>
            setTakes(Object.fromEntries(all.map((r) => [r.sectionId, { rec: { samples: r.samples, sampleRate: r.sampleRate }, startAt: r.startAt }]))),
          );
        })
        .catch(() => {});
    });
    // Before Truly changes a song, unsaved edits are saved so nothing is lost.
    const stopFlush = pc.onFlush(async () => {
      if (autosaveTimer.current) {
        clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
      }
      if (latest.current.saveState !== 'saved') {
        await saveSong(latest.current.song);
        setSaveState('saved');
      }
    });
    return () => {
      stopChanged();
      stopFlush();
    };
  }, [initial.id]);

  function keepTake(sectionId: string, t: Take) {
    setTakes((all) => ({ ...all, [sectionId]: t }));
    saveRecording({ sectionId, songId: song.id, samples: t.rec.samples, sampleRate: t.rec.sampleRate, startAt: t.startAt }).catch(() =>
      setFileError('The recording could not be kept in this browser. It works until you close the song.'),
    );
  }

  /** Guesses the key from the tune, once there is a tune and no key yet. */
  function guessKeyIfNeeded() {
    if (song.meta.key) return;
    const guesses = guessKey(song.sections.flatMap((s) => s.melody));
    if (guesses.length) {
      setSong(updateMeta(song, { key: guesses[0].name }));
      setKeyNote(`Your tune sounds most like ${guesses[0].name}. Other close fits: ${guesses[1].name}, ${guesses[2].name}. Change it under Song settings; Undo goes back.`);
    }
  }

  /** Opens a workspace in the main pane. If it was in the side pane, the two swap. */
  function open(ws: Workspace) {
    setMelodyNotice(null);
    // The key is worked out only once the melody is down, when chords or the sheet need it.
    if (ws === 'chords' || ws === 'sheet') guessKeyIfNeeded();
    if (ws === side) setSide(main);
    setMain(ws);
    setKeyPane('main');
  }
  /** Opens a workspace in the second pane, beside the main one. */
  function openBeside(ws: Workspace) {
    if (ws === main) return;
    if (ws === 'chords' || ws === 'sheet') guessKeyIfNeeded();
    setSide(ws);
    setKeyPane('side');
  }
  useEffect(() => {
    if (!openRequest?.workspace) return;
    const ws = WORKSPACES.find((w) => w.id === openRequest.workspace)?.id;
    if (ws) open(ws);
    // Only a new request opens a workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest?.n]);
  function toggleSplit() {
    if (side) setSide(null);
    else openBeside(main === 'lyrics' ? 'melody' : 'lyrics');
  }

  /**
   * Sets the tempo and beat. The first time, the notes are placed from the
   * recording. After that the notes are never placed again and never move:
   * they stay on their bars and beats, and the grid with its notes stretches
   * or slides under the voice line.
   */
  function applyBeat(tempo: number, timeSignature: [number, number], tappedStart: number) {
    if (!active || !take) return;
    const meta = { ...song.meta, tempo, timeSignature };
    const barTicks = ticksPerBar(meta);
    const beatSeconds = 60 / tempo;
    const keep = take.startAt !== null && (active.melody.length > 0 || active.chords.length > 0);
    // Never cut off the start of the clip: bar 1 moves back by whole bars.
    const startAt = startBeforeFirstNote(
      tappedStart,
      analyseRecording(take.rec).notes[0]?.start,
      (barTicks / TICKS_PER_BEAT) * beatSeconds,
      beatSeconds / 8,
    );
    keepTake(active.id, { ...take, startAt });
    let next = updateMeta(song, { tempo, timeSignature });

    if (keep) {
      setSong(next);
      return;
    }

    const all = transcribe(analyseRecording(take.rec).frames, { tempo, startAt, grid: TICKS_PER_BEAT / 4, length: 256 * barTicks });
    const lastEnd = Math.max(0, ...all.notes.map((n) => n.tick + n.dur));
    const bars = Math.min(256, Math.max(1, Math.ceil(lastEnd / barTicks)));
    next = updateSection(next, active.id, {
      bars,
      melody: all.notes,
      chords: trimToLength(active.chords, bars * barTicks),
    });
    setSong(next);
    setMelodyNotice(
      all.notes.length
        ? `Placed ${all.notes.length} notes over ${bars} bars. Orange notes are ones the app is unsure of. Changing the speed or grid from now on keeps every note on its beat; only your voice line slides under them.`
        : 'No notes were heard. Try recording again a little louder, humming on “da” or “la”.',
    );
  }
  /** Puts the notes in the part, adding bars when a note is placed past its end. */
  function growToFit(current: Song, id: string, melody: Note[]): Song {
    const section = current.sections.find((s) => s.id === id);
    const barTicks = ticksPerBar(current.meta);
    const lastEnd = Math.max(0, ...melody.map((n) => n.tick + n.dur));
    const bars = Math.min(256, Math.max(section?.bars ?? 1, Math.ceil(lastEnd / barTicks)));
    return updateSection(current, id, bars !== section?.bars ? { melody, bars } : { melody });
  }
  /** A new time signature keeps every note where it is and only regroups the bars. */
  function changeTimeSignature(timeSignature: [number, number]) {
    if (!active) return;
    const barTicks = ticksPerBar({ ...song.meta, timeSignature });
    const lastEnd = Math.max(0, ...active.melody.map((n) => n.tick + n.dur));
    const bars = Math.min(256, Math.max(1, Math.ceil(lastEnd / barTicks)));
    let next = updateMeta(song, { timeSignature });
    next = updateSection(next, active.id, { bars, chords: trimToLength(active.chords, bars * barTicks) });
    setSong(next);
  }
  // Save automatically shortly after each change.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaveState('unsaved');
    const timer = setTimeout(() => {
      autosaveTimer.current = null;
      setSaveState('saving');
      saveSong(song)
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('error'));
    }, AUTOSAVE_DELAY_MS);
    autosaveTimer.current = timer;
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

  const hasWords = (x: Song['sections'][number]) => x.lyrics.some((l) => l.trim());

  /** One workspace, drawn in a pane. */
  function workspace(ws: Workspace) {
    const needsPart = ws === 'melody' || ws === 'chords' || ws === 'lyrics';
    if (needsPart && !active)
      return (
        <section className="panel coming-soon">
          <p className="muted">This song has no parts yet. Add one with “+ Add part” on the left.</p>
        </section>
      );
    switch (ws) {
      case 'record':
        return (
          <RecordStep
            sections={song.sections}
            sectionId={activeId}
            onSectionChange={setActiveId}
            take={take}
            onTake={(rec: Recording) => activeId && keepTake(activeId, { rec, startAt: null })}
            onNext={() => open('melody')}
            onSkip={() => open('melody')}
          />
        );
      case 'melody':
        return (
          active && (
            <MelodyEditor
              key={active.id}
              section={active}
              meta={song.meta}
              take={take}
              beatKnown={beatFromRecording}
              status={melodyNotice}
              beatStrip={
                take ? <BeatControls key={`beat-${active.id}`} take={take} meta={song.meta} onBeat={applyBeat} onTimeSignature={changeTimeSignature} /> : null
              }
              onTake={(t) => keepTake(active.id, t)}
              onRecordStep={() => open('record')}
              onChangeNotes={(melody) => setHistory((h) => record(h, growToFit(h.present, active.id, melody)))}
            />
          )
        );
      case 'chords':
        return (
          active && (
            <ChordEditor
              key={active.id}
              section={active}
              meta={song.meta}
              onChangeOctave={(chordOctave) => setHistory((h) => record(h, updateMeta(h.present, { chordOctave })))}
              onChangeChords={(chords) => setHistory((h) => record(h, updateSection(h.present, active.id, { chords })))}
            />
          )
        );
      case 'lyrics':
        return (
          active && (
            <LyricsEditor
              section={active}
              meta={song.meta}
              onChangeLyrics={(lyrics) => setHistory((h) => record(h, updateSection(h.present, active.id, { lyrics })))}
              onChangeNotes={(melody) => setHistory((h) => record(h, updateSection(h.present, active.id, { melody })))}
            />
          )
        );
      case 'sheet':
        return <LeadSheet song={song} />;
      case 'song':
        return (
        <>
          <section className="panel" aria-labelledby="sections-heading" data-tour="sections">
            <h2 id="sections-heading">Arrange: song parts</h2>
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
                      open('melody');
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
        );
    }
  }

  /** The heading of a pane in split view: its workspace, and swap or close. */
  function paneHead(which: 'main' | 'side') {
    const ws = which === 'main' ? main : side;
    if (!ws || !side) return null;
    return (
      <div className="pane-head">
        {which === 'main' && <strong>{labelOf(ws)}</strong>}
        {which === 'side' ? (
          <>
            <select aria-label="Workspace in the right pane" value={ws} onChange={(e) => openBeside(e.target.value as Workspace)}>
              {WORKSPACES.filter((w) => w.id !== main).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
            <span className="spacer" />
            <button className="quiet" title="Swap the two panes" onClick={() => open(ws)}>
              Swap ⇄
            </button>
            <button className="quiet" aria-label="Close the right pane" title="Close the right pane" onClick={() => setSide(null)}>
              ✕
            </button>
          </>
        ) : (
          <span className="muted small">{keyPane === 'main' ? 'Keyboard shortcuts work here' : 'Click here for its keyboard shortcuts'}</span>
        )}
      </div>
    );
  }

  return (
    <main className={`editor studio-app${side ? ' split' : ''}`}>
      <nav className="ws-bar" aria-label="Workspaces" data-tour="workspaces">
        <span className="ws-logo" aria-hidden="true">
          ✦
        </span>
        {WORKSPACES.map((w) => (
          <button
            key={w.id}
            data-tour={`ws-${w.id}`}
            className={`ws${main === w.id ? ' current' : side === w.id ? ' beside' : ''}`}
            aria-current={main === w.id ? 'page' : undefined}
            title={`${w.hint}. Shift+click opens it beside.`}
            onClick={(e) => (e.shiftKey ? openBeside(w.id) : open(w.id))}
          >
            <span className="ws-icon" aria-hidden="true">
              {w.icon}
            </span>
            <span className="ws-label">{w.label}</span>
          </button>
        ))}
      </nav>

      <aside className="parts-col" aria-label="Song parts" data-tour="parts">
        <div className="parts-title">
          <span className="strip-label">Song parts</span>
        </div>
        <ul className="parts">
          {song.sections.map((x) => (
            <li key={x.id}>
              <button
                className={`part-card${x.id === activeId ? ' current' : ''}`}
                aria-current={x.id === activeId ? 'true' : undefined}
                onClick={() => setActiveId(x.id)}
              >
                <span className="part-top">
                  <span className="part-name">{x.name}</span>
                  <span className="part-bars">{x.bars} bars</span>
                </span>
                <span className="part-dots" aria-label={`${x.melody.length ? 'Has' : 'No'} tune, ${x.chords.length ? 'has' : 'no'} chords, ${hasWords(x) ? 'has' : 'no'} words`}>
                  <span className={`dot${x.melody.length ? ' on' : ''}`} title="Tune" />
                  <span className={`dot${x.chords.length ? ' on' : ''}`} title="Chords" />
                  <span className={`dot${hasWords(x) ? ' on' : ''}`} title="Words" />
                  <span className="dots-key">tune · chords · words</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button
          className="add-part"
          onClick={() => {
            const next = addSection(song, newType);
            setSong(next);
            setActiveId(next.sections[next.sections.length - 1].id);
          }}
        >
          + Add {newType}
        </button>
        <select aria-label="Type of part to add" value={newType} onChange={(e) => setNewType(e.target.value as SectionType)}>
          {SECTION_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </aside>

      <div className="stage">
      <header className="app-bar" data-tour="header">
        <button className="quiet back" title="All songs" onClick={closeEditor}>
          ← Songs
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
        <span className="spacer" />
        <details className="menu song-chip" data-tour="song-settings">
          <summary className="chip" title="Key, tempo, time and style">
            {song.meta.key || 'No key yet'} · {song.meta.tempo} BPM · {song.meta.timeSignature.join('/')}
          </summary>
          <div className="pop-panel menu-panel right settings-panel">
        <section className="panel song-settings" aria-labelledby="details-heading" data-tour="details">
          <h2 id="details-heading">Song settings</h2>
          <p className="muted">The app guesses the key from your tune once it is down. Change anything here if you like; the genre sets the style of the backing band.</p>
          <div className="fields">
            {beatFromRecording ? (
              <p className="muted">
                Tempo {song.meta.tempo} beats per minute, {song.meta.timeSignature.join('/')}: these come from your
                recording. Change them in Tune so the notes move with them.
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
          </div>
        </details>
        <button className={`chip split-toggle${side ? ' on' : ''}`} aria-pressed={Boolean(side)} title="Show two workspaces side by side" onClick={toggleSplit}>
          Split view
        </button>
        <button
          className="icon"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={history.past.length === 0}
          onClick={() => setHistory(undo)}
        >
          ↶
        </button>
        <button
          className="icon"
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          disabled={history.future.length === 0}
          onClick={() => setHistory(redo)}
        >
          ↷
        </button>
        <details className="menu">
          <summary className="chip export">Export ▾</summary>
          <div className="pop-panel menu-panel right">
            <button onClick={() => open('sheet')}>View lead sheet</button>
            <button onClick={() => saving(downloadMidi(song, fileBaseFor(song)))}>MIDI file</button>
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
              Lead sheet (MusicXML)
            </button>
            <button
              title="Lyrics with chords, for songbook and guitar apps"
              onClick={() =>
                saving(saveFile(`${fileBaseFor(song)}-chordpro.txt`, new Blob([songToChordPro(song)], { type: 'text/plain' })))
              }
            >
              ChordPro (lyrics and chords)
            </button>
            <button onClick={() => saving(downloadSong(song))}>Song file (backup)</button>
          </div>
        </details>
        <details className="menu">
          <summary className="chip" aria-label="More">
            ⋯
          </summary>
          <div className="pop-panel menu-panel right">
            <button aria-pressed={showFeedback} onClick={() => setShowFeedback(!showFeedback)}>
              Send feedback
            </button>
            <button onClick={() => window.dispatchEvent(new Event(OPEN_TOUR_EVENT))}>Tutorial</button>
            <ThemeToggle />
          </div>
        </details>
      </header>
      {fileError && (
        <p className="error" role="alert">
          {fileError}
        </p>
      )}
      {keyNote && (
        <p className="notice" role="status">
          {keyNote}{' '}
          <button className="link" onClick={() => setKeyNote(null)}>
            OK
          </button>
        </p>
      )}
      {showFeedback && (
        <Feedback
          song={`${song.sections.length} sections, ${totalBars(song)} bars in the song order, ${song.sections.filter((x) => x.melody.length).length} with melody, ${song.sections.filter((x) => x.lyrics.some((l) => l.trim())).length} with lyrics`}
          onClose={() => setShowFeedback(false)}
        />
      )}
      <div className="panes">
        <div
          className={`pane${side && keyPane === 'main' ? ' keys' : ''}`}
          ref={mainPane}
          onPointerDownCapture={() => setKeyPane('main')}
          onFocusCapture={() => setKeyPane('main')}
        >
          {paneHead('main')}
          <div className="pane-body">{workspace(main)}</div>
        </div>
        {side && (
          <div
            className={`pane${keyPane === 'side' ? ' keys' : ''}`}
            ref={sidePane}
            onPointerDownCapture={() => setKeyPane('side')}
            onFocusCapture={() => setKeyPane('side')}
          >
            {paneHead('side')}
            <div className="pane-body">{workspace(side)}</div>
          </div>
        )}
      </div>
      </div>
    </main>
  );
}
