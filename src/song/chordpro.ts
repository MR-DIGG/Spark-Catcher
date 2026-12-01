/**
 * ChordPro export: the song as text, with chords in square brackets just
 * before the words they are played on, for example "[C]Twinkle twinkle [F]little
 * star". Guitarists' apps and songbook programs (OnSong, SongbookPro,
 * the ChordPro program) read it. See https://www.chordpro.org.
 */
import { ticksPerBar } from './melody';
import type { Section, Song } from './model';

const BARS_PER_LINE = 4;

const ENVIRONMENTS: Partial<Record<Section['type'], string>> = {
  verse: 'verse',
  chorus: 'chorus',
  bridge: 'bridge',
};

/** One section's lines: lyrics with chords where there are syllables, otherwise a chord chart. */
function sectionLines(section: Section, barTicks: number): string[] {
  const lines: string[] = [];
  const chords = [...section.chords].sort((a, b) => a.tick - b.tick);
  const sung = [...section.melody].filter((n) => n.syllable).sort((a, b) => a.tick - b.tick);
  for (let first = 0; first < section.bars; first += BARS_PER_LINE) {
    const start = first * barTicks;
    const end = Math.min(section.bars, first + BARS_PER_LINE) * barTicks;
    const lineChords = chords.filter((c) => c.tick >= start && c.tick < end);
    const inLine = sung.filter((n) => n.tick >= start && n.tick < end);
    if (inLine.length === 0) {
      // No words here: a chord chart, one cell per bar ("-" for a bar with no chord).
      if (lineChords.length) {
        const cells: string[] = [];
        for (let t = start; t < end; t += barTicks) {
          const inBar = lineChords.filter((c) => c.tick >= t && c.tick < t + barTicks);
          cells.push(inBar.length ? inBar.map((c) => `[${c.symbol}]`).join(' ') : '-');
        }
        lines.push('| ' + cells.join(' | ') + ' |');
      }
      continue;
    }
    let text = '';
    let next = 0;
    for (const n of inLine) {
      // Chords that start at or before this syllable go just before it.
      while (next < lineChords.length && lineChords[next].tick <= n.tick) text += `[${lineChords[next++].symbol}]`;
      const syllable = n.syllable!.trim();
      // "twin-" joins onto the next syllable; other syllables end a word.
      text += syllable.endsWith('-') ? syllable.slice(0, -1) : `${syllable} `;
    }
    while (next < lineChords.length) text += `[${lineChords[next++].symbol}]`;
    lines.push(text.trimEnd());
  }
  return lines;
}

export function songToChordPro(song: Song): string {
  const barTicks = ticksPerBar(song.meta);
  const out: string[] = [`{title: ${song.title}}`];
  if (song.meta.key) out.push(`{key: ${song.meta.key.replace(' major', '').replace(' minor', 'm')}}`);
  out.push(`{tempo: ${song.meta.tempo}}`, `{time: ${song.meta.timeSignature.join('/')}}`);
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  for (const id of song.form) {
    const section = byId.get(id);
    if (!section) continue;
    out.push('');
    const env = ENVIRONMENTS[section.type];
    out.push(env ? `{start_of_${env}: ${section.name}}` : `{comment: ${section.name}}`);
    out.push(...sectionLines(section, barTicks));
    if (env) out.push(`{end_of_${env}}`);
  }
  return out.join('\n') + '\n';
}
