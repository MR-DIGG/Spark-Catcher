import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ownsKeys } from '../keys';
import type { Chord, Note, Section, SongMeta } from '../song/model';
import { chordLow, DEFAULT_CHORD_OCTAVE, TICKS_PER_BEAT } from '../song/model';
import { ticksPerBar } from '../song/melody';
import { readBars, splitPoint, writeBars, type BarChords } from '../song/chords';
import {
  chordMood,
  chordNoteNames,
  chordPitchClasses,
  chordPitches,
  chordsWithNote,
  type NoteChord,
  chordVariants,
  colorChords,
  diatonicChords,
  numeralFor,
  parseChord,
  progressionChords,
  PROGRESSIONS,
} from '../music/chords';
import { parseKey, pitchName, type Key } from '../music/theory';
import { playBand, previewChord, previewPitch, stopPlayback, type BandParts } from '../audio/player';
import { barFit, chordAt, guessKey, noteAt, noteFit, strongBeats, suggestChords, type ChordSuggestion } from '../music/harmony';
import { arrangeSection } from '../song/arrange';

/** A place a chord can go: a whole bar, or one half of a split bar. */
interface Slot {
  bar: number;
  half: 0 | 1;
}

type Tab = 'key' | 'note' | 'ideas';
type Layer = 'melody' | 'chords' | 'bass' | 'drums';

const OCTAVE_NAMES: Record<number, string> = { 2: 'Low', 3: 'Middle', 4: 'High', 5: 'Higher' };

const SHORTCUTS: [string, string][] = [
  ['Space', 'Play or stop, from the chosen bar'],
  ['← →', 'Choose the bar before or after'],
  ['1 to 7', 'Put a chord from the key (I to vii) in the chosen bar'],
  ['S', 'Split the bar into two chords, or join it again'],
  ['Delete', 'Remove the chord'],
  ['Ctrl + Z / Ctrl + Y', 'Undo, redo'],
];

/**
 * Harmony workspace: the melody bar by bar with the chord over each bar, a
 * playback bar to hear melody, chords and bass together, and a chord picker
 * with the key's chords, colour chords, and the chords that contain a note.
 */
export function ChordEditor({
  section,
  meta,
  header,
  onChangeChords,
  onChangeOctave,
}: {
  section: Section;
  meta: SongMeta;
  /** Shown at the left of the transport bar, such as which part this is. */
  header?: ReactNode;
  onChangeChords: (chords: Chord[]) => void;
  onChangeOctave: (octave: number) => void;
}) {
  /** The editor on screen, to tell whether it has the keyboard in split view. */
  const rootRef = useRef<HTMLElement>(null);
  const [slot, setSlot] = useState<Slot>({ bar: 0, half: 0 });
  const [noteIndex, setNoteIndex] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('key');
  const [playTick, setPlayTick] = useState<number | null>(null);
  const [loop, setLoop] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ melody: true, chords: true, bass: true, drums: false });
  const [hearOnPick, setHearOnPick] = useState(true);
  const [custom, setCustom] = useState('');
  const [suggestions, setSuggestions] = useState<ChordSuggestion[] | null>(null);
  const [hearingIdea, setHearingIdea] = useState<string | null>(null);
  const playId = useRef(0);
  const frame = useRef<number | null>(null);

  const [beatsPerBar, unit] = meta.timeSignature;
  const barTicks = ticksPerBar(meta);
  const beatTicks = Math.round(TICKS_PER_BEAT * (4 / unit));
  const split = splitPoint(beatsPerBar, beatTicks);
  const strong = strongBeats(beatsPerBar, beatTicks);
  const octave = meta.chordOctave ?? DEFAULT_CHORD_OCTAVE;
  const low = chordLow(meta);

  const chosenKey = parseKey(meta.key);
  const guessed = useMemo(() => (chosenKey ? null : (guessKey(section.melody)[0]?.name ?? null)), [chosenKey, section.melody]);
  const key: Key | null = chosenKey ?? (guessed ? parseKey(guessed) : null);
  const keyName = meta.key || guessed;

  const bars = readBars(section.chords, section.bars, barTicks, split);
  const bar = Math.min(slot.bar, section.bars - 1);
  const half: 0 | 1 = bars[bar]?.split ? slot.half : 0;
  const slotStart = bar * barTicks + (half ? split : 0);
  const slotEnd = bars[bar]?.split && !half ? bar * barTicks + split : (bar + 1) * barTicks;
  const slotSymbol = half ? bars[bar]?.second : bars[bar]?.first;
  const slotName = `bar ${bar + 1}${bars[bar]?.split ? (half ? ', second half' : ', first half') : ''}`;

  // Pitch range of the melody, for drawing it bar by bar.
  const pitches = section.melody.map((n) => n.pitch);
  const top = pitches.length ? Math.max(...pitches) + 1 : 72;
  const bottom = pitches.length ? Math.min(...pitches) - 1 : 60;
  const rows = top - bottom + 1;

  const flats = key?.flats ?? false;
  const noteName = (pitch: number) => pitchName(pitch, flats).replace(/-?\d+$/, '');

  // A fresh part: start again at bar 1.
  useEffect(() => {
    setSlot({ bar: 0, half: 0 });
    setNoteIndex(null);
    setSuggestions(null);
  }, [section.id]);

  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** The strong-beat notes of a slot: notes sounding on beat 1 or the middle beat. */
  function strongNotesIn(start: number, end: number): number[] {
    const barStart = Math.floor(start / barTicks) * barTicks;
    const out: number[] = [];
    for (const s of strong) {
      const t = barStart + s;
      if (t < start || t >= end) continue;
      const i = noteAt(section.melody, t);
      if (i >= 0 && !out.includes(i)) out.push(i);
    }
    return out;
  }
  const isStrong = (n: Note, barStart: number) =>
    strong.some((s) => barStart + s >= n.tick && barStart + s < n.tick + n.dur);

  const slotStrong = strongNotesIn(slotStart, slotEnd);
  const selectedNote = noteIndex !== null ? section.melody[noteIndex] : undefined;
  // The note the "chords for a note" list is about: the chosen one, or the slot's strong-beat note.
  const focusIndex = selectedNote ? noteIndex! : (slotStrong[0] ?? null);
  const focusNote = focusIndex !== null ? section.melody[focusIndex] : undefined;

  // ---- Changing chords ------------------------------------------------------

  function commit(next: BarChords[]) {
    onChangeChords(writeBars(next, barTicks, split));
  }

  function put(symbol: string, target: Slot = { bar, half }) {
    const next = bars.map((b) => ({ ...b }));
    const b = next[target.bar];
    if (!b) return;
    if (b.split && target.half === 1) b.second = symbol;
    else b.first = symbol;
    commit(next);
    if (symbol && hearOnPick) {
      const with_ = writeBars(next, barTicks, split);
      void play(target.bar, target.bar + 1, false, with_);
    } else if (symbol) {
      void previewChord(chordPitches(symbol, low));
    }
  }

  function toggleSplit(target = bar) {
    const next = bars.map((b) => ({ ...b }));
    const b = next[target];
    if (b.split) {
      b.split = false;
      b.second = '';
    } else {
      b.split = true;
      b.second = b.first;
    }
    commit(next);
    setSlot({ bar: target, half: 0 });
  }

  function choose(s: Slot) {
    setSlot(s);
    setNoteIndex(null);
  }

  function step(by: 1 | -1) {
    const order: Slot[] = bars.flatMap((b, i) => (b.split ? [{ bar: i, half: 0 as const }, { bar: i, half: 1 as const }] : [{ bar: i, half: 0 as const }]));
    const at = order.findIndex((s) => s.bar === bar && s.half === half);
    const next = order[Math.max(0, Math.min(order.length - 1, at + by))];
    if (next) choose(next);
  }

  /** The slot a melody note is in (where its chord goes). */
  function slotOf(n: Note): Slot {
    const b = Math.min(section.bars - 1, Math.floor(n.tick / barTicks));
    const half = bars[b]?.split && n.tick - b * barTicks >= split ? 1 : 0;
    return { bar: b, half };
  }

  // ---- Sound ---------------------------------------------------------------

  function stop() {
    playId.current++;
    stopPlayback();
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setPlayTick(null);
    setHearingIdea(null);
  }

  /** Plays bars `fromBar` up to (not including) `toBar`, with the chosen layers. */
  async function play(fromBar: number, toBar: number, repeat: boolean, chords: Chord[] = section.chords, only?: Partial<Record<Layer, boolean>>) {
    stop();
    const id = ++playId.current;
    const use = { ...layers, ...only };
    const from = fromBar * barTicks;
    const end = Math.min(section.bars, toBar) * barTicks;
    const parts: BandParts = {};
    if (use.melody) parts.melody = section.melody.map((n) => ({ ...n, velocity: 0.8 }));
    if (use.chords) {
      // The chord on every beat, a little louder on strong beats, so it is easy to hear against the melody.
      parts.piano = chords.flatMap((c) => {
        const out: (Note & { velocity: number })[] = [];
        for (let t = c.tick; t < c.tick + c.dur; t += beatTicks) {
          const accent = strong.includes(t % barTicks);
          for (const pitch of chordPitches(c.symbol, low)) {
            out.push({ tick: t, dur: Math.min(beatTicks, c.tick + c.dur - t), pitch, velocity: accent ? 0.6 : 0.42 });
          }
        }
        return out;
      });
    }
    if (use.bass) {
      parts.bass = chords.flatMap((c) => {
        const p = parseChord(c.symbol);
        return p ? [{ tick: c.tick, dur: c.dur, pitch: 36 + p.root, velocity: 0.7 }] : [];
      });
    }
    if (use.drums) parts.drums = arrangeSection({ ...section, chords }, meta).drums;
    const tempo = meta.tempo * speed;
    await playBand(parts, tempo, end, () => {
      if (playId.current !== id) return;
      if (repeat) void play(fromBar, toBar, true, chords, only);
      else stop();
    }, from);
    if (playId.current !== id) return;
    const t0 = performance.now() + 100;
    const tick = () => {
      if (playId.current !== id) return;
      const t = from + ((performance.now() - t0) / 1000) * (tempo / 60) * TICKS_PER_BEAT;
      setPlayTick(Math.max(from, Math.min(end, t)));
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }

  const playing = playTick !== null;
  const togglePlay = () => (playing ? stop() : void play(bar, loop ? bar + 1 : section.bars, loop));

  // ---- Keyboard -------------------------------------------------------------

  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!ownsKeys(rootRef.current)) return;
    if (e.key === ' ') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      put('');
    } else if (e.key.toLowerCase() === 's') {
      toggleSplit();
    } else if (key && /^[1-7]$/.test(e.key)) {
      put(diatonicChords(key)[Number(e.key) - 1].symbol);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- Pieces ----------------------------------------------------------------

  /** How well a chord fits the melody in the chosen slot. */
  function fitOf(symbol: string): 'good' | 'ok' | 'clash' | null {
    const f = barFit(section.melody, slotStart, slotEnd, symbol, key ?? { tonic: 0, mode: 'major', flats: false }, beatTicks);
    if (f === null) return null;
    // A chord that has the strong-beat notes in it nearly always works.
    const strongIn = slotStrong.length > 0 && slotStrong.every((i) => chordPitchClasses(symbol).includes(section.melody[i].pitch % 12));
    if (strongIn || f >= 0.45) return 'good';
    return f > 0 ? 'ok' : 'clash';
  }
  const FIT_TEXT = { good: 'fits the melody here', ok: 'works, with some tension', clash: 'clashes with the melody here' };

  function chordTile(symbol: string, numeral?: string | null, hint?: string) {
    const fit = fitOf(symbol);
    const has = focusNote && chordPitchClasses(symbol).includes(focusNote.pitch % 12);
    return (
      <button
        key={symbol}
        className={`chord-tile${symbol === slotSymbol ? ' on' : ''}`}
        title={`${symbol}: ${chordNoteNames(symbol, flats).join(' ')}${fit ? `. ${FIT_TEXT[fit]}` : ''}`}
        onClick={() => put(symbol)}
      >
        <span className="tile-top">
          <span className="chord-symbol">{symbol}</span>
          {fit && <span className={`fit-dot ${fit}`} aria-label={FIT_TEXT[fit]} />}
        </span>
        {numeral && <span className="numeral">{numeral}</span>}
        <span className="tile-notes">
          {chordNoteNames(symbol, flats).map((n, i) => (
            <span key={i} className={has && chordPitchClasses(symbol)[i] === focusNote!.pitch % 12 ? 'hit' : ''}>
              {n}
            </span>
          ))}
        </span>
        <span className="tile-mood">{hint ?? chordMood(symbol)}</span>
      </button>
    );
  }

  function hearIdea(id: string, symbols: string[]) {
    if (hearingIdea === id) {
      stop();
      return;
    }
    const chords = symbols.flatMap((s, i) => (s ? [{ tick: i * barTicks, dur: barTicks, symbol: s }] : []));
    void play(0, section.bars, false, chords).then(() => setHearingIdea(id));
  }
  function useIdea(symbols: string[]) {
    stop();
    onChangeChords(symbols.flatMap((s, i) => (s ? [{ tick: i * barTicks, dur: barTicks, symbol: s }] : [])));
  }

  const customValid = parseChord(custom) !== null;

  // ---- The bars --------------------------------------------------------------

  const barCards = bars.map((b, i) => {
    const start = i * barTicks;
    const end = start + barTicks;
    const notes = section.melody
      .map((n, index) => ({ n, index }))
      .filter(({ n }) => n.tick < end && n.tick + n.dur > start)
      .sort((x, y) => x.n.tick - y.n.tick);
    const halves: { half: 0 | 1; from: number; to: number; symbol: string }[] = b.split
      ? [
          { half: 0, from: start, to: start + split, symbol: b.first },
          { half: 1, from: start + split, to: end, symbol: b.second },
        ]
      : [{ half: 0, from: start, to: end, symbol: b.first }];
    const pct = (t: number) => `${((t - start) / barTicks) * 100}%`;
    const isPlaying = playTick !== null && playTick >= start && playTick < end;
    return (
      <div key={i} className={`cbar${i === bar ? ' selected' : ''}${isPlaying ? ' playing' : ''}`} role="group" aria-label={`Bar ${i + 1}`}>
        <div className="cbar-head">
          <span className="cbar-num">{i + 1}</span>
          {halves.map((h) => {
            const chosen = i === bar && h.half === half;
            return (
              <button
                key={h.half}
                className={`cbar-chord${chosen ? ' on' : ''}${h.symbol ? '' : ' empty'}`}
                aria-pressed={chosen}
                aria-label={`Bar ${i + 1}${b.split ? (h.half ? ' second half' : ' first half') : ''}: ${h.symbol || 'no chord'}`}
                onClick={() => {
                  choose({ bar: i, half: h.half });
                  if (h.symbol) void previewChord(chordPitches(h.symbol, low));
                }}
              >
                <span className="chord-symbol">{h.symbol || '+'}</span>
                {h.symbol && <span className="numeral">{numeralFor(h.symbol, key) ?? ''}</span>}
              </button>
            );
          })}
        </div>
        <div
          className="cbar-roll"
          onClick={(e) => {
            if (e.target !== e.currentTarget) return;
            const r = e.currentTarget.getBoundingClientRect();
            const t = start + ((e.clientX - r.left) / r.width) * barTicks;
            choose({ bar: i, half: b.split && t - start >= split ? 1 : 0 });
          }}
        >
          {/* Rows of the chord's notes, so you can see which melody notes are in the chord. */}
          {halves.flatMap((h) => {
            const pcs = chordPitchClasses(h.symbol);
            const out: ReactNode[] = [];
            for (let p = bottom; p <= top; p++) {
              if (!pcs.includes(((p % 12) + 12) % 12)) continue;
              out.push(
                <span
                  key={`${h.half}-${p}`}
                  className="chord-row"
                  style={{ left: pct(h.from), width: pct(start + (h.to - h.from)), top: `${((top - p) / rows) * 100}%`, height: `${100 / rows}%` }}
                />,
              );
            }
            return out;
          })}
          {Array.from({ length: beatsPerBar }, (_, k) => (
            <span key={`beat-${k}`} className={`beat-line${strong.includes(k * beatTicks) ? ' strong' : ''}`} style={{ left: pct(start + k * beatTicks) }} />
          ))}
          {notes.map(({ n, index }) => {
            const from = Math.max(start, n.tick);
            const to = Math.min(end, n.tick + n.dur);
            const chord = chordAt(section.chords, n.tick)?.symbol ?? '';
            const fit = chord ? noteFit(n, chord, key, beatTicks) : null;
            const s = isStrong(n, start);
            return (
              <button
                key={index}
                className={`mnote${fit ? ` fit-${fit}` : ''}${s ? ' strong' : ''}${index === focusIndex && (tab === 'note' || selectedNote) ? ' focus' : ''}`}
                style={{ left: pct(from), width: `calc(${pct(start + (to - from))} - 1px)`, top: `${((top - n.pitch) / rows) * 100}%`, height: `${100 / rows}%` }}
                title={`${pitchName(n.pitch, flats)}${s ? ', on a strong beat' : ''}${chord ? ` (${fit === 'chord' ? `in ${chord}` : fit === 'clash' ? `clashes with ${chord}` : `passing note over ${chord}`})` : ''}. Click to see chords with this note.`}
                aria-label={`Melody note ${pitchName(n.pitch, flats)}${s ? ', strong beat' : ''}`}
                onClick={() => {
                  setSlot(slotOf({ ...n, tick: Math.max(start, n.tick) }));
                  setNoteIndex(index);
                  setTab('note');
                  void previewPitch(n.pitch);
                }}
              />
            );
          })}
          {isPlaying && <span className="cbar-playhead" style={{ left: pct(playTick!) }} />}
        </div>
        <div className="cbar-notes" aria-hidden="true">
          {notes.filter(({ n }) => n.tick >= start).map(({ n, index }) => (
            <span key={index} className={isStrong(n, start) ? 'strong' : ''}>
              {noteName(n.pitch)}
            </span>
          ))}
        </div>
      </div>
    );
  });

  // ---- The picker ------------------------------------------------------------

  const noteChords = focusNote ? chordsWithNote(focusNote.pitch, key) : [];
  const groups: { id: NoteChord['group']; title: string }[] = [
    { id: 'key', title: 'In your key' },
    { id: 'keyFlavour', title: 'Spicier, still in your key' },
    { id: 'color', title: 'Colour chords (borrowed)' },
    { id: 'outside', title: 'Further out' },
  ];

  const picker = (
    <aside className="chord-picker" aria-label="Choose a chord">
      <div className="picker-target">
        <span className="strip-label">Chord for</span> <strong>{slotName}</strong>
        {slotSymbol && <span className="muted"> · now {slotSymbol}</span>}
        <div className="muted small">
          {slotStrong.length > 0 ? (
            <>
              Strong-beat note{slotStrong.length > 1 ? 's' : ''}:{' '}
              {slotStrong.map((i, k) => (
                <button key={i} className="linklike" onClick={() => { setNoteIndex(i); setTab('note'); void previewPitch(section.melody[i].pitch); }}>
                  {noteName(section.melody[i].pitch)}
                  {k < slotStrong.length - 1 ? ',' : ''}
                </button>
              ))}{' '}
              <span>(a chord that has {slotStrong.length > 1 ? 'these' : 'this'} usually fits)</span>
            </>
          ) : (
            'No melody note on the strong beat here.'
          )}
        </div>
      </div>
      <div className="segmented picker-tabs" role="tablist">
        {([['key', 'Key chords'], ['note', 'From a note'], ['ideas', 'Ideas']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'key' && (
        <div className="picker-body">
          {key ? (
            <>
              <p className="muted small">
                Chords in <strong>{keyName}</strong>
                {!chosenKey && ' (a guess from your melody; set the key under Song settings)'}. Upper case numerals are major (bright), lower case are minor (sad). A green dot means it fits the melody here.
              </p>
              <div className="tile-grid">
                {diatonicChords(key).map((c) => (
                  chordTile(c.symbol, c.numeral)
                ))}
              </div>
              <p className="pop-title">Colour chords</p>
              <p className="muted small">Borrowed from outside the key, for a twist. Use them now and then.</p>
              <div className="tile-grid">
                {colorChords(key).map((c) => (
                  chordTile(c.symbol, c.numeral, c.hint)
                ))}
              </div>
            </>
          ) : (
            <p className="muted small">Add some melody notes in Tune, or set a key under Song settings, to see the chords of the key.</p>
          )}
          {slotSymbol && (
            <>
              <p className="pop-title">Flavours of {slotSymbol}</p>
              <div className="flavours">
                {chordVariants(slotSymbol).map((v) => (
                  <button key={v} className={v === slotSymbol ? 'on' : ''} title={`${chordNoteNames(v, flats).join(' ')}: ${chordMood(v)}`} onClick={() => put(v)}>
                    {v}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="any-chord">
            <input
              placeholder="Any chord, e.g. E7"
              aria-label="Any chord"
              value={custom}
              size={12}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && customValid) put(custom.trim());
              }}
            />
            <button disabled={!customValid} onClick={() => put(custom.trim())}>
              Put in {slotName}
            </button>
          </div>
        </div>
      )}

      {tab === 'note' && (
        <div className="picker-body">
          {focusNote ? (
            <>
              <p className="small">
                Chords with <strong>{noteName(focusNote.pitch)}</strong> in them
                <span className="muted">
                  {' '}
                  (the note {selectedNote ? 'you picked' : 'on the strong beat'} in {slotName}). Click one to put it there.
                </span>
              </p>
              {groups.map((g) => {
                const list = noteChords.filter((c) => c.group === g.id);
                if (!list.length) return null;
                return (
                  <div key={g.id}>
                    <p className="pop-title">{g.title}</p>
                    <ul className="note-chords">
                      {list.map((c) => {
                        const fit = fitOf(c.symbol);
                        return (
                          <li key={c.symbol}>
                            <button className={c.symbol === slotSymbol ? 'on' : ''} onClick={() => put(c.symbol, slotOf(focusNote))}>
                              <span className="chord-symbol">{c.symbol}</span>
                              <span className="numeral">{c.numeral ?? numeralFor(c.symbol, key) ?? ''}</span>
                              <span className="muted">
                                {noteName(focusNote.pitch)} is the {c.role} · {chordNoteNames(c.symbol, flats).join(' ')}
                              </span>
                              {fit && <span className={`fit-dot ${fit}`} aria-label={FIT_TEXT[fit]} />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </>
          ) : (
            <p className="muted small">
              Click a melody note in any bar (notes on strong beats have a bright outline) to see every chord that has that note in it.
            </p>
          )}
        </div>
      )}

      {tab === 'ideas' && (
        <div className="picker-body">
          <p className="muted small">Whole-part ideas. Using one replaces this part's chords (Undo brings them back).</p>
          {key && (
            <button
              className="primary"
              onClick={() => setSuggestions(suggestChords(section.melody, key, section.bars, barTicks, beatTicks))}
            >
              Suggest chords for my melody
            </button>
          )}
          {(suggestions ?? []).map((sg) => (
            ideaRow(`s-${sg.symbols.join(' ')}`, sg.name, section.melody.length ? `fits ${Math.round(sg.fit * 100)}% of the melody` : '', sg.symbols)
          ))}
          {key && <p className="pop-title">Well-known progressions</p>}
          {key &&
            PROGRESSIONS[key.mode].map((p) => {
              const symbols = progressionChords(key, p, section.bars);
              return ideaRow(p.name, p.name, '', symbols);
            })}
        </div>
      )}
    </aside>
  );

  function ideaRow(id: string, name: string, detail: string, symbols: string[]) {
    return (
      <div key={id} className="suggestion">
        <div>
          <strong>{name}</strong>
          {detail && <span className="muted"> · {detail}</span>}
          <div className="suggestion-chords">{symbols.slice(0, 8).join('  ')}{symbols.length > 8 ? ' …' : ''}</div>
        </div>
        <div className="suggestion-actions">
          <button onClick={() => hearIdea(id, symbols)}>{hearingIdea === id ? '■ Stop' : '▶ Hear'}</button>
          <button onClick={() => useIdea(symbols)}>Use</button>
        </div>
      </div>
    );
  }

  const filled = bars.filter((b) => b.first || b.second).length;

  return (
    <section className="studio chord-studio" ref={rootRef} aria-label={`Chords: ${section.name}`} data-tour="chords">
      <div className="studio-bar transport">
        {header}
        <div className="transport-buttons">
          {playing ? (
            <button className="icon play" title="Stop (Space)" aria-label="Stop" onClick={stop}>
              ■
            </button>
          ) : (
            <button className="icon play" title={`Play from bar ${bar + 1} (Space)`} aria-label="Play" onClick={togglePlay}>
              ▶
            </button>
          )}
          <button className="icon" title="Play from bar 1" aria-label="Play from bar 1" onClick={() => void play(0, section.bars, false)}>
            ⏮
          </button>
          <button
            className={`icon${loop ? ' on' : ''}`}
            aria-pressed={loop}
            title={loop ? 'Looping the chosen bar: click to stop looping' : 'Loop the chosen bar, to try chords on it'}
            aria-label="Loop the chosen bar"
            onClick={() => {
              stop();
              setLoop(!loop);
            }}
          >
            🔁
          </button>
        </div>
        <span className="readout" title="Bar playing or chosen">
          {playTick !== null ? Math.floor(playTick / barTicks) + 1 : bar + 1}.{playTick !== null ? Math.floor((playTick % barTicks) / beatTicks) + 1 : 1}
        </span>
        <div className="segmented" role="group" aria-label="What to hear">
          {(['melody', 'chords', 'bass', 'drums'] as const).map((l) => (
            <button
              key={l}
              className={layers[l] ? 'on' : ''}
              aria-pressed={layers[l]}
              onClick={() => {
                setLayers({ ...layers, [l]: !layers[l] });
                if (playing) stop();
              }}
            >
              {l[0].toUpperCase() + l.slice(1)}
            </button>
          ))}
        </div>
        <div className="octave-control" role="group" aria-label="Chord octave" title="How high the chords sound. Changes only the sound, never your chords or notes.">
          <span className="strip-label">Chord octave</span>
          <button className="icon" aria-label="Chords lower" disabled={octave <= 2} onClick={() => { onChangeOctave(octave - 1); void previewChord(chordPitches(slotSymbol || 'C', 12 * octave)); }}>
            −
          </button>
          <span className="readout octave-readout">{OCTAVE_NAMES[octave] ?? octave} ({octave})</span>
          <button className="icon" aria-label="Chords higher" disabled={octave >= 5} onClick={() => { onChangeOctave(octave + 1); void previewChord(chordPitches(slotSymbol || 'C', 12 * (octave + 2))); }}>
            +
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Playback speed">
          {[0.5, 0.75, 1].map((v) => (
            <button key={v} className={speed === v ? 'on' : ''} aria-pressed={speed === v} onClick={() => { setSpeed(v); if (playing) stop(); }}>
              {v === 1 ? '1×' : `${v}×`}
            </button>
          ))}
        </div>
        <details className="tool-pop drop shortcuts">
          <summary className="chip" title="Keyboard shortcuts">
            ⌨ Keys
          </summary>
          <div className="pop-panel">
            <p className="pop-title">Shortcuts</p>
            <dl className="shortcut-list">
              {SHORTCUTS.map(([k, d]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{d}</dd>
                </div>
              ))}
            </dl>
          </div>
        </details>
      </div>
      <div className="studio-bar chord-tools">
        <button className={bars[bar]?.split ? 'on' : ''} aria-pressed={bars[bar]?.split ?? false} title="Two chords in this bar, changing on the middle beat (S)" onClick={() => toggleSplit()}>
          ✂ {bars[bar]?.split ? 'Join bar' : 'Split bar'}
        </button>
        <button disabled={!slotSymbol} title="Remove this chord (Delete)" onClick={() => put('')}>
          ✕ Remove chord
        </button>
        <label className="inline" title="After picking a chord, play that bar with the melody so you can compare by ear">
          <input type="checkbox" checked={hearOnPick} onChange={(e) => setHearOnPick(e.target.checked)} /> Hear the bar when I pick a chord
        </label>
        <span className="strip-message">
          {filled} of {section.bars} bars have chords
        </span>
      </div>
      <div className="studio-body chord-body">
        <div className="bars-area" aria-label="Bars of the melody with their chords">
          {section.melody.length === 0 && (
            <p className="muted small bars-empty">This part has no melody yet; you can still pick chords, or add notes in Tune first.</p>
          )}
          {barCards}
        </div>
        {picker}
      </div>
      <div className="studio-status" role="status">
        <span className="legend">
          <span className="mnote-key fit-chord" /> in the chord <span className="mnote-key fit-passing" /> passing note{' '}
          <span className="mnote-key fit-clash" /> clashes <span className="mnote-key strong" /> strong beat
        </span>{' '}
        <span className="muted">Pick a bar, then a chord. Click a melody note to see the chords that contain it.</span>
      </div>
    </section>
  );
}
