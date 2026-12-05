import { useEffect, useState } from 'react';
import { playBand, stopPlayback } from '../audio/player';
import { arrangeSong, PARTS, styleFor, type Part } from '../song/arrange';
import { ticksPerBar } from '../song/melody';
import type { Song } from '../song/model';

const PART_NAMES: Record<Part, string> = { melody: 'Melody', piano: 'Piano', bass: 'Bass', drums: 'Drums', pad: 'Pad' };
const STYLE_NAMES = { pop: 'pop', rock: 'rock', folk: 'folk (lighter verses, picked piano)' };

/** Plays the whole song in its song order with a backing band that follows the chords. */
export function SongPlayer({ song }: { song: Song }) {
  const [playing, setPlaying] = useState(false);
  const [on, setOn] = useState<Record<Part, boolean>>({ melody: true, piano: true, bass: true, drums: true, pad: true });
  const [from, setFrom] = useState(0);

  useEffect(() => () => stopPlayback(), []);
  useEffect(() => {
    if (from >= song.form.length) setFrom(0);
  }, [from, song.form.length]);

  const names = new Map(song.sections.map((s) => [s.id, s.name]));
  const hasChords = song.sections.some((s) => song.form.includes(s.id) && s.chords.length > 0);

  async function play() {
    const { parts, length } = arrangeSong(song);
    const sections = new Map(song.sections.map((s) => [s.id, s]));
    const barTicks = ticksPerBar(song.meta);
    const fromTick = song.form.slice(0, from).reduce((t, id) => t + (sections.get(id)?.bars ?? 0) * barTicks, 0);
    const chosen = Object.fromEntries(PARTS.map((p) => [p, on[p] ? parts[p] : []]));
    setPlaying(true);
    await playBand(chosen, song.meta.tempo, length, () => setPlaying(false), fromTick);
  }

  return (
    <div className="song-player" data-tour="play">
      <h3>Hear the whole song</h3>
      <p className="muted hint">
        Plays the song order with a simple {STYLE_NAMES[styleFor(song.meta.genre)]} band that follows your chords. Change
        the genre in Song settings (top bar) for a different feel.
        {!hasChords && ' Add chords to the sections to hear the band.'}
      </p>
      <div className="toolbar">
        {playing ? (
          <button
            onClick={() => {
              stopPlayback();
              setPlaying(false);
            }}
          >
            ■ Stop
          </button>
        ) : (
          <button className="primary" disabled={song.form.length === 0} onClick={() => void play()}>
            ▶ Play song
          </button>
        )}
        <label className="inline">
          From
          <select value={from} onChange={(e) => setFrom(Number(e.target.value))}>
            {song.form.map((id, i) => (
              <option key={`${id}-${i}`} value={i}>
                {i + 1}. {names.get(id) ?? '?'}
              </option>
            ))}
          </select>
        </label>
        {PARTS.map((p) => (
          <label key={p} className="inline">
            <input type="checkbox" checked={on[p]} onChange={(e) => setOn({ ...on, [p]: e.target.checked })} />
            {PART_NAMES[p]}
          </label>
        ))}
      </div>
    </div>
  );
}
