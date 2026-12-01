/**
 * Growing a short idea into a full song: song form templates, and new
 * sections made from the songwriter's own melody (variations, not new tunes),
 * so the whole song stays recognisably theirs.
 */
import { diatonicChords, progressionChords } from '../music/chords';
import { guessKey, suggestChords } from '../music/harmony';
import { parseKey, scalePitchClasses, type Key } from '../music/theory';
import { chordsFromBars } from './chords';
import { HIGHEST_PITCH, LOWEST_PITCH, sortNotes, ticksPerBar } from './melody';
import { createSection, TICKS_PER_BEAT, type Note, type Section, type SectionType, type Song } from './model';

export interface FormTemplate {
  name: string;
  parts: SectionType[];
}

export const FORM_TEMPLATES: FormTemplate[] = [
  { name: 'Pop: Verse, Chorus, Verse, Chorus, Bridge, Chorus', parts: ['verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus'] },
  {
    name: 'Pop with pre-chorus: Verse, Pre-chorus, Chorus (twice), Bridge, Chorus',
    parts: ['verse', 'prechorus', 'chorus', 'verse', 'prechorus', 'chorus', 'bridge', 'chorus'],
  },
  {
    name: 'Rock: Intro, Verse, Chorus, Verse, Chorus, Bridge, Chorus, Outro',
    parts: ['intro', 'verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus', 'outro'],
  },
  { name: 'Folk: Verse, Verse, Chorus, Verse, Chorus', parts: ['verse', 'verse', 'chorus', 'verse', 'chorus'] },
  { name: 'Classic (AABA): Verse, Verse, Bridge, Verse', parts: ['verse', 'verse', 'bridge', 'verse'] },
];

const LABELS: Record<SectionType, string> = {
  intro: 'Intro',
  verse: 'Verse',
  prechorus: 'Pre-chorus',
  chorus: 'Chorus',
  bridge: 'Bridge',
  outro: 'Outro',
  other: 'Other',
};

/**
 * Sets the song order to a template. Existing sections are used where their
 * type fits; each new verse gets its own section (same tune, new words), a
 * chorus repeats as the same section, and missing sections are added empty.
 * Nothing in an existing section is changed.
 */
export function applyFormTemplate(song: Song, template: FormTemplate): Song {
  const sections = [...song.sections];
  const used = new Map<SectionType, number>();
  const form: string[] = [];
  for (const type of template.parts) {
    const n = used.get(type) ?? 0;
    used.set(type, n + 1);
    const ofType = sections.filter((s) => s.type === type);
    // Choruses (and pre-choruses) repeat the same words; other parts get a new section each time.
    const repeats = type === 'chorus' || type === 'prechorus';
    let section = repeats ? ofType[0] : ofType[n];
    if (!section) {
      const first = ofType[0];
      section = createSection(type, n === 0 ? LABELS[type] : `${LABELS[type]} ${n + 1}`);
      if (first) {
        // A later verse: the same tune and chords as the first, ready for new words.
        section = {
          ...section,
          bars: first.bars,
          melody: first.melody.map(({ syllable: _s, ...note }) => ({ ...note })),
          chords: first.chords.map((c) => ({ ...c })),
        };
      }
      sections.push(section);
    }
    form.push(section.id);
  }
  return { ...song, sections, form };
}

/** Seeded random numbers, so "Suggest again" gives a different but repeatable idea. */
function random(seed: number): () => number {
  let s = (seed * 2654435761) % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Position of a pitch on the scale as a number of scale steps from C0, plus any semitone off the scale. */
function toStep(pitch: number, key: Key): { step: number; off: number } {
  const pcs = scalePitchClasses(key).map((pc) => (pc - key.tonic + 12) % 12).sort((a, b) => a - b);
  const rel = pitch - key.tonic;
  const octave = Math.floor(rel / 12);
  const inOct = rel - octave * 12;
  let idx = 0;
  for (let i = 0; i < pcs.length; i++) if (pcs[i] <= inOct) idx = i;
  return { step: octave * 7 + idx, off: inOct - pcs[idx] };
}

function fromStep(step: number, off: number, key: Key): number {
  const pcs = scalePitchClasses(key).map((pc) => (pc - key.tonic + 12) % 12).sort((a, b) => a - b);
  const octave = Math.floor(step / 7);
  const idx = step - octave * 7;
  return key.tonic + octave * 12 + pcs[idx] + off;
}

/** Moves a melody up or down along the scale (so it stays in key). */
export function shiftInScale(notes: Note[], steps: number, key: Key): Note[] {
  return notes.map((n) => {
    const { step, off } = toStep(n.pitch, key);
    return { ...n, pitch: fromStep(step + steps, off, key) };
  });
}

/** Turns a melody upside down around its first note, along the scale. */
export function invertInScale(notes: Note[], key: Key): Note[] {
  if (notes.length === 0) return notes;
  const axis = toStep(notes[0].pitch, key).step;
  return notes.map((n) => {
    const { step, off } = toStep(n.pitch, key);
    return { ...n, pitch: fromStep(2 * axis - step, off, key) };
  });
}

/** Keeps the rhythm but plays the pitches backwards. */
function reversePitches(notes: Note[]): Note[] {
  const pitches = notes.map((n) => n.pitch).reverse();
  return notes.map((n, i) => ({ ...n, pitch: pitches[i] }));
}

/** Repeats a bit of melody to fill `length` ticks. */
function fill(motif: Note[], motifLength: number, length: number): Note[] {
  if (motif.length === 0 || motifLength <= 0) return [];
  const out: Note[] = [];
  for (let start = 0; start < length; start += motifLength) {
    for (const n of motif) {
      const tick = start + n.tick;
      if (tick >= length) continue;
      out.push({ ...n, tick, dur: Math.min(n.dur, length - tick) });
    }
  }
  return out;
}

/** Brings a melody back into a singable range (about C3 to C6) by whole octaves. */
function intoRange(notes: Note[]): Note[] {
  if (notes.length === 0) return notes;
  const avg = notes.reduce((s, n) => s + n.pitch, 0) / notes.length;
  const shift = avg > 79 ? -12 : avg < 55 ? 12 : 0;
  return notes.map((n) => ({ ...n, pitch: Math.min(HIGHEST_PITCH, Math.max(LOWEST_PITCH, n.pitch + shift)) }));
}

/** The section whose melody new sections are made from: the chorus if it has notes, else the verse, else any. */
function sourceSection(song: Song, exclude: string): Section | null {
  const withNotes = song.sections.filter((s) => s.id !== exclude && s.melody.length > 0);
  return withNotes.find((s) => s.type === 'chorus') ?? withNotes.find((s) => s.type === 'verse') ?? withNotes[0] ?? null;
}

export interface Suggestion {
  melody: Note[];
  chords: Section['chords'];
  /** What was done, in plain words. */
  description: string;
}

/**
 * Makes a melody and chords for a section from the rest of the song.
 * `seed` picks between several ideas; the same seed gives the same idea.
 */
export function suggestSection(song: Song, sectionId: string, seed = 1): Suggestion | null {
  const target = song.sections.find((s) => s.id === sectionId);
  if (!target) return null;
  const key =
    parseKey(song.meta.key) ?? parseKey(guessKey(song.sections.flatMap((s) => s.melody))[0]?.name ?? '') ?? parseKey('C major')!;
  const barTicks = ticksPerBar(song.meta);
  const beatTicks = Math.round(TICKS_PER_BEAT * (4 / song.meta.timeSignature[1]));
  const length = target.bars * barTicks;
  const rand = random(seed);
  const source = sourceSection(song, sectionId);

  let melody: Note[] = [];
  let description: string;
  if (!source) {
    description = 'There is no melody yet to build on, so this is a chord progression to start from.';
  } else {
    const src = sortNotes(source.melody);
    // A motif: the first one or two bars of the source.
    const motifBars = Math.min(source.bars, rand() < 0.5 ? 1 : 2);
    const motifLength = motifBars * barTicks;
    const motif = src.filter((n) => n.tick < motifLength).map((n) => ({ ...n, dur: Math.min(n.dur, motifLength - n.tick) }));
    const whole = src.filter((n) => n.tick < length);
    const name = source.name;
    switch (target.type) {
      case 'prechorus': {
        const up = 1 + Math.floor(rand() * 2);
        melody = fill(shiftInScale(motif, up, key), motifLength, length);
        description = `The opening of ${name}, moved up ${up} scale step${up > 1 ? 's' : ''} and repeated to build towards the chorus.`;
        break;
      }
      case 'bridge': {
        const choice = Math.floor(rand() * 3);
        if (choice === 0) {
          melody = fill(shiftInScale(invertInScale(motif, key), 2, key), motifLength, length);
          description = `The opening of ${name}, turned upside down and moved up, for contrast.`;
        } else if (choice === 1) {
          melody = fill(shiftInScale(reversePitches(motif), 3, key), motifLength, length);
          description = `The opening of ${name} with its notes in reverse order, moved up a fourth.`;
        } else {
          // Half as many notes: every other note, held twice as long.
          const sparse = motif.filter((_, i) => i % 2 === 0).map((n) => ({ ...n, dur: Math.min(n.dur * 2, motifLength - n.tick) }));
          melody = fill(shiftInScale(sparse, -2, key), motifLength, length);
          description = `A calmer version of the opening of ${name}: fewer, longer notes, a little lower.`;
        }
        break;
      }
      case 'intro':
      case 'outro': {
        // The last bars of the source, ending on the home note.
        const tail = whole.length ? fill(motif, motifLength, length) : [];
        melody = tail;
        if (melody.length) {
          const last = melody[melody.length - 1];
          const step = toStep(last.pitch, key).step;
          const home = fromStep(step - (((step % 7) + 7) % 7), 0, key);
          melody[melody.length - 1] = { ...last, pitch: home, dur: length - last.tick };
        }
        description =
          target.type === 'intro'
            ? `The opening of ${name} as an intro, ending on the home note.`
            : `The opening of ${name} as an outro, ending on the home note and held.`;
        break;
      }
      case 'verse': {
        const down = -(2 + Math.floor(rand() * 2));
        melody = fill(shiftInScale(motif, down, key), motifLength, length);
        description = `The opening of ${name}, moved down ${-down} scale steps for a lower, calmer verse.`;
        break;
      }
      case 'chorus': {
        const up = 2 + Math.floor(rand() * 2);
        melody = fill(shiftInScale(motif, up, key), motifLength, length);
        description = `The opening of ${name}, moved up ${up} scale steps for a bigger chorus.`;
        break;
      }
      default: {
        melody = fill(invertInScale(motif, key), motifLength, length);
        description = `The opening of ${name}, turned upside down.`;
      }
    }
    melody = intoRange(sortNotes(melody));
  }

  // Chords that fit the new melody, with the usual shape of each kind of section.
  const options = suggestChords(melody, key, target.bars, barTicks, beatTicks, 8);
  const tonic = diatonicChords(key)[0].symbol;
  const dominant = diatonicChords(key)[4].symbol;
  const preferred =
    target.type === 'bridge'
      ? options.find((o) => o.symbols[0] !== tonic)
      : target.type === 'prechorus'
        ? options.find((o) => o.symbols[o.symbols.length - 1] === dominant)
        : target.type === 'outro'
          ? options.find((o) => o.symbols[o.symbols.length - 1] === tonic)
          : undefined;
  let symbols = (preferred ?? options[Math.floor(rand() * Math.min(2, options.length))] ?? options[0])?.symbols ?? [];
  if (target.type === 'bridge' && !preferred) {
    // A bridge usually avoids starting on the home chord: start somewhere else.
    const degrees = key.mode === 'major' ? [6, 4, 1, 5] : [6, 3, 7, 1];
    symbols = progressionChords(key, { name: 'Bridge', degrees }, target.bars);
  }
  const chords = chordsFromBars(symbols, barTicks);
  return { melody, chords, description };
}
