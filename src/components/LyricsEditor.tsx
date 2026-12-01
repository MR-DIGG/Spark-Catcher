import { useEffect, useState } from 'react';
import { TICKS_PER_BEAT, type Note, type Section, type SongMeta } from '../song/model';
import { splitLyrics } from '../lyrics/syllables';
import { loadWords, rhymeScheme, rhymesFor, syllablesOf, type Rhymes, type WordList } from '../lyrics/words';
import { checkStress } from '../lyrics/stress';
import { ticksPerBar } from '../song/melody';
import { clearSyllables, placeSyllables } from '../lyrics/place';
import { AiDrafts } from './AiDrafts';

/**
 * Lyrics for one section: type the words line by line, see how many
 * syllables each line has, and put the words on the melody notes.
 */
export function LyricsEditor({
  section,
  meta,
  onChangeLyrics,
  onChangeNotes,
}: {
  section: Section;
  meta: SongMeta;
  onChangeLyrics: (lines: string[]) => void;
  onChangeNotes: (notes: Note[]) => void;
}) {
  const [text, setText] = useState(section.lyrics.join('\n'));
  const [message, setMessage] = useState<string | null>(null);
  const [words, setWords] = useState<WordList | null>(null);
  const [rhymeWord, setRhymeWord] = useState('');
  const [rhymes, setRhymes] = useState<Rhymes | null | 'unknown'>(null);

  useEffect(() => {
    let live = true;
    void loadWords().then((w) => live && setWords(w));
    return () => {
      live = false;
    };
  }, []);

  function findRhymes(word: string) {
    setRhymeWord(word);
    if (!words || !word.trim()) return setRhymes(null);
    setRhymes(rhymesFor(word, words) ?? 'unknown');
  }

  // Show the section's own words when switching sections (or after undo).
  useEffect(() => {
    setText(section.lyrics.join('\n'));
  }, [section.id, section.lyrics]);
  useEffect(() => setMessage(null), [section.id]);

  const lines = text.split('\n');
  const syllables = splitLyrics(text);
  const notes = section.melody.length;
  const scheme = words ? rhymeScheme(lines, words) : [];
  const lineCount = (line: string) =>
    line
      .split(/\s+/)
      .filter((w) => /[a-z]/i.test(w))
      .reduce((n, w) => n + syllablesOf(w, words), 0);
  const lastWord = (line: string) =>
    line
      .trim()
      .split(/\s+/)
      .filter((w) => /[a-z]/i.test(w))
      .pop() ?? '';
  const beatTicks = Math.round(TICKS_PER_BEAT * (4 / meta.timeSignature[1]));
  const stressProblems = words ? checkStress(section.melody, words, beatTicks, ticksPerBar(meta)) : [];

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
    <section className="panel" aria-labelledby="lyrics-heading" data-tour="lyrics">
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
            <li key={i}>
              {line.trim() && (
                <>
                  {scheme[i] && <span className="rhyme-letter" title="Lines with the same letter rhyme">{scheme[i]}</span>}
                  {lineCount(line)} syllables{' '}
                  <button className="link" onClick={() => findRhymes(lastWord(line))}>
                    rhymes
                  </button>
                </>
              )}
            </li>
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
      <div className="toolbar">
        <label className="inline">
          Rhymes for
          <input
            value={rhymeWord}
            size={12}
            placeholder="a word"
            onChange={(e) => setRhymeWord(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') findRhymes(rhymeWord);
            }}
          />
        </label>
        <button disabled={!words || !rhymeWord.trim()} onClick={() => findRhymes(rhymeWord)}>
          Find rhymes
        </button>
      </div>
      {rhymes === 'unknown' && <p className="muted">“{rhymeWord}” is not in the word list, so no rhymes can be found.</p>}
      {rhymes && rhymes !== 'unknown' && (
        <div className="rhymes">
          <p>
            <strong>Rhymes:</strong> {rhymes.perfect.length ? rhymes.perfect.join(', ') : 'none among common words'}
          </p>
          <p>
            <strong>Near rhymes:</strong> {rhymes.near.length ? rhymes.near.join(', ') : 'none'}
          </p>
        </div>
      )}
      <AiDrafts
        sectionName={section.name}
        lines={lines}
        onAdd={(line) => {
          const kept = text.replace(/\s+$/, '');
          const joined = kept ? `${kept}\n${line}` : line;
          setText(joined);
          onChangeLyrics(joined.split('\n'));
        }}
      />
      {stressProblems.length > 0 && (
        <div className="stress-check" role="status">
          <strong>Stress check:</strong> these words are sung with the beat on the wrong syllable. Try moving the
          words or the notes so the strong syllable lands on a beat.
          <ul>
            {stressProblems.map((p) => (
              <li key={p.noteIndex}>
                “{p.word}” is sung {p.sung}, but said {p.said}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
