import { useEffect, useState } from 'react';
import type { Note, Section } from '../song/model';
import { lineSyllables, splitLyrics } from '../lyrics/syllables';
import { clearSyllables, placeSyllables } from '../lyrics/place';

/**
 * Lyrics for one section: type the words line by line, see how many
 * syllables each line has, and put the words on the melody notes.
 */
export function LyricsEditor({
  section,
  onChangeLyrics,
  onChangeNotes,
}: {
  section: Section;
  onChangeLyrics: (lines: string[]) => void;
  onChangeNotes: (notes: Note[]) => void;
}) {
  const [text, setText] = useState(section.lyrics.join('\n'));
  const [message, setMessage] = useState<string | null>(null);

  // Show the section's own words when switching sections (or after undo).
  useEffect(() => {
    setText(section.lyrics.join('\n'));
  }, [section.id, section.lyrics]);
  useEffect(() => setMessage(null), [section.id]);

  const lines = text.split('\n');
  const syllables = splitLyrics(text);
  const notes = section.melody.length;

  function save() {
    const next = text.replace(/\s+$/, '').split('\n');
    if (next.join('\n') !== section.lyrics.join('\n')) onChangeLyrics(next[0] === '' && next.length === 1 ? [] : next);
  }

  function putOnNotes() {
    save();
    const result = placeSyllables(section.melody, syllables);
    onChangeNotes(result.notes);
    if (result.leftover.length) {
      setMessage(
        `The words have ${result.leftover.length} more syllable${result.leftover.length === 1 ? '' : 's'} than the melody has notes. ` +
          `Left over: “${result.leftover.join(' ').replace(/- /g, '')}”. Add notes, or shorten the words.`,
      );
    } else if (result.emptyNotes) {
      setMessage(
        `All words placed. The last ${result.emptyNotes} note${result.emptyNotes === 1 ? ' has' : 's have'} no words (fine for a held "ooh", or add more words).`,
      );
    } else setMessage('Every note has its syllable.');
  }

  return (
    <section className="panel" aria-labelledby="lyrics-heading">
      <h2 id="lyrics-heading">Lyrics: {section.name}</h2>
      <p className="muted hint">
        One line per line of the song. Syllables are split for you; type a hyphen to split a word yourself
        (“ev-ery”).
      </p>
      <div className="lyrics-grid">
        <textarea
          aria-label="Lyrics"
          rows={Math.max(4, lines.length + 1)}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
        />
        <ol className="line-counts" aria-label="Syllables per line">
          {lines.map((line, i) => (
            <li key={i}>{line.trim() ? `${lineSyllables(line)} syllables` : ''}</li>
          ))}
        </ol>
      </div>
      <div className="toolbar">
        <button className="primary" disabled={syllables.length === 0 || notes === 0} onClick={putOnNotes}>
          Put words on the notes
        </button>
        <button
          className="quiet"
          disabled={!section.melody.some((n) => n.syllable)}
          onClick={() => {
            onChangeNotes(clearSyllables(section.melody));
            setMessage(null);
          }}
        >
          Take words off the notes
        </button>
        <span className="muted">
          {syllables.length} syllables, {notes} notes
        </span>
      </div>
      {message && (
        <p className="typing-help" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
