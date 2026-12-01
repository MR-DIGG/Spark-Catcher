import { useState } from 'react';
import type { Chord, Section, SongMeta } from '../song/model';
import { ticksPerBar } from '../song/melody';
import { chordsByBar, chordsFromBars, setBarChord } from '../song/chords';
import { chordPitches, diatonicChords, parseChord, progressionChords, PROGRESSIONS } from '../music/chords';
import { parseKey } from '../music/theory';
import { previewChord } from '../audio/player';

/**
 * Chords for one section, one chord per bar. Pick a bar, then a chord from
 * the palette; the next bar is picked automatically so a progression can be
 * entered with a few clicks.
 */
export function ChordEditor({
  section,
  meta,
  onChangeChords,
}: {
  section: Section;
  meta: SongMeta;
  onChangeChords: (chords: Chord[]) => void;
}) {
  const [selectedBar, setSelectedBar] = useState(0);
  const [progressionIndex, setProgressionIndex] = useState(0);
  const [custom, setCustom] = useState('');

  const musicKey = parseKey(meta.key);
  const barTicks = ticksPerBar(meta);
  const bars = chordsByBar(section.chords, section.bars, barTicks);
  const palette = musicKey ? diatonicChords(musicKey) : [];
  const progressions = musicKey ? PROGRESSIONS[musicKey.mode] : [];
  const bar = Math.min(selectedBar, section.bars - 1);

  function place(symbol: string) {
    onChangeChords(setBarChord(section.chords, section.bars, barTicks, bar, symbol));
    if (symbol) void previewChord(chordPitches(symbol));
    if (symbol && bar < section.bars - 1) setSelectedBar(bar + 1);
  }

  function applyProgression() {
    if (!musicKey) return;
    const symbols = progressionChords(musicKey, progressions[progressionIndex], section.bars);
    onChangeChords(chordsFromBars(symbols, barTicks));
  }

  const customValid = parseChord(custom) !== null;

  return (
    <section className="panel" aria-labelledby="chords-heading">
      <h2 id="chords-heading">Chords: {section.name}</h2>

      <div className="chord-bars" role="list" aria-label="Chords by bar">
        {bars.map((symbol, i) => (
          <button
            key={i}
            role="listitem"
            className={`chord-bar${i === bar ? ' selected' : ''}`}
            aria-label={`Bar ${i + 1}: ${symbol || 'no chord'}`}
            aria-pressed={i === bar}
            onClick={() => {
              setSelectedBar(i);
              if (symbol) void previewChord(chordPitches(symbol));
            }}
          >
            <span className="bar-number">{i + 1}</span>
            <span className="chord-symbol">{symbol || '–'}</span>
          </button>
        ))}
      </div>

      {musicKey ? (
        <>
          <p className="muted hint">Chords in {meta.key}. Click one to put it in bar {bar + 1}.</p>
          <div className="palette">
            {palette.map((c) => (
              <button key={c.symbol} className="chord-button" onClick={() => place(c.symbol)}>
                <span className="chord-symbol">{c.symbol}</span>
                <span className="numeral">{c.numeral}</span>
              </button>
            ))}
          </div>
          <div className="toolbar">
            <label className="inline">
              Progression
              <select value={progressionIndex} onChange={(e) => setProgressionIndex(Number(e.target.value))}>
                {progressions.map((p, i) => (
                  <option key={p.name} value={i}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={applyProgression}>Fill all bars</button>
          </div>
        </>
      ) : (
        <p className="muted hint">Choose a key in Song details to see the chords that fit it.</p>
      )}

      <div className="toolbar">
        <label className="inline">
          Any chord
          <input
            placeholder="e.g. E7, Fmaj7"
            value={custom}
            size={10}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && customValid) place(custom.trim());
            }}
          />
        </label>
        <button disabled={!customValid} onClick={() => place(custom.trim())}>
          Put in bar {bar + 1}
        </button>
        <button className="quiet" onClick={() => place('')}>
          Clear bar {bar + 1}
        </button>
      </div>
    </section>
  );
}
