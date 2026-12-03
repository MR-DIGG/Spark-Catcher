/**
 * A simple backing band for the song: piano, bass, drums and a soft pad
 * that follow the chords, in the style of the song's genre. Like the
 * melody, the band is made of notes in ticks, so it can be played back
 * or exported to MIDI.
 */
import { chordPitches, parseChord } from '../music/chords';
import { chordAt } from '../music/harmony';
import { ticksPerBar } from './melody';
import { chordLow, TICKS_PER_BEAT, type Section, type SectionType, type Song, type SongMeta } from './model';

export const PARTS = ['melody', 'piano', 'bass', 'drums', 'pad'] as const;
export type Part = (typeof PARTS)[number];

export interface PartNote {
  tick: number;
  dur: number;
  pitch: number;
  /** 0 to 1. */
  velocity: number;
}

export type Arrangement = Record<Part, PartNote[]>;

/** General MIDI drum sounds (channel 10). */
export const DRUM = { kick: 36, sideStick: 37, snare: 38, hat: 42, openHat: 46, crash: 49, tambourine: 54 } as const;

export type Style = 'pop' | 'rock' | 'folk';

/** The band style for a genre. */
export function styleFor(genre: string): Style {
  if (genre === 'rock') return 'rock';
  if (genre === 'folk' || genre === 'singer-songwriter') return 'folk';
  return 'pop';
}

/** How loud and busy each kind of section is: verses lighter, choruses fuller. */
const ENERGY: Record<SectionType, number> = {
  intro: 0.6,
  verse: 0.7,
  prechorus: 0.8,
  chorus: 1,
  bridge: 0.75,
  outro: 0.6,
  other: 0.75,
};

interface Meter {
  /** Beats in a bar, as written (6 in 6/8). */
  beats: number;
  /** Ticks in one written beat (an eighth note in 6/8). */
  beat: number;
  /** Beats grouped in threes (6/8, 9/8, 12/8). */
  compound: boolean;
}

function meterOf(meta: SongMeta): Meter {
  const [beats, unit] = meta.timeSignature;
  return { beats, beat: Math.round(TICKS_PER_BEAT * (4 / unit)), compound: unit === 8 && beats % 3 === 0 && beats >= 6 };
}

/** The main pulses of a bar (the dotted beats in 6/8), as beat numbers from 0. */
function pulses(m: Meter): number[] {
  const step = m.compound ? 3 : 1;
  const out: number[] = [];
  for (let b = 0; b < m.beats; b += step) out.push(b);
  return out;
}

/** Drum hits in one bar: [beat position (may be fractional), sound, velocity]. */
function drumBar(m: Meter, style: Style, energy: number): [number, number, number][] {
  const hits: [number, number, number][] = [];
  const main = pulses(m);
  // Kick on the first pulse of each half bar, snare (or a lighter sound) on the others: the backbeat.
  const half = Math.ceil(main.length / 2);
  main.forEach((p, i) => {
    const strong = i === 0 || (main.length >= 4 && i === half);
    if (strong) hits.push([p, DRUM.kick, 0.9]);
    else if (style === 'folk') hits.push([p, DRUM.tambourine, 0.5]);
    else hits.push([p, main.length === 3 && energy < 0.9 ? DRUM.sideStick : DRUM.snare, main.length === 3 ? 0.55 : 0.8]);
  });
  if (style === 'rock' && !m.compound && m.beats >= 4) hits.push([half + 0.5, DRUM.kick, 0.7]);
  // Hi-hat: eighth notes (every written beat in compound time); folk keeps it quiet.
  if (energy >= 0.7 || style !== 'folk') {
    const step = m.compound ? 1 : 0.5;
    for (let b = 0; b < m.beats; b += step) {
      const onPulse = Number.isInteger(b) && main.includes(b);
      const vel = (style === 'rock' ? 0.6 : 0.4) * (onPulse ? 1 : 0.7);
      hits.push([b, style === 'folk' ? DRUM.tambourine : DRUM.hat, style === 'folk' ? vel * 0.6 : vel]);
    }
  }
  return hits;
}

/** Positions in a bar where piano and bass play, in beats, with how long each lasts. */
function rhythm(m: Meter, style: Style, part: 'piano' | 'bass'): [number, number][] {
  const main = pulses(m);
  const pulseLen = m.compound ? 3 : 1;
  if (style === 'rock') {
    // Driving eighth notes (written beats in compound time).
    const step = m.compound ? 1 : 0.5;
    const out: [number, number][] = [];
    for (let b = 0; b < m.beats; b += step) out.push([b, step]);
    return part === 'piano' ? main.map((p) => [p, pulseLen]) : out;
  }
  if (style === 'folk' && part === 'piano') {
    // Broken chords, like a picked guitar: one note per eighth (per written beat in compound time).
    const step = m.compound ? 1 : 0.5;
    const out: [number, number][] = [];
    for (let b = 0; b < m.beats; b += step) out.push([b, step]);
    return out;
  }
  if (part === 'bass') {
    // Root on the strong pulses, held to the next one.
    const strong = main.filter((_, i) => i === 0 || (main.length >= 4 && i === Math.ceil(main.length / 2)));
    return strong.map((p, i) => [p, (strong[i + 1] ?? m.beats) - p]);
  }
  // Pop piano: a chord on every pulse.
  return main.map((p) => [p, pulseLen]);
}

function rootPitch(symbol: string, low: number): number | null {
  const c = parseChord(symbol);
  if (!c) return null;
  return low + ((c.root - (low % 12) + 12) % 12);
}

/** The band for one section, starting at tick 0. */
export function arrangeSection(section: Section, meta: SongMeta, style: Style = styleFor(meta.genre)): Omit<Arrangement, 'melody'> {
  const m = meterOf(meta);
  const barTicks = ticksPerBar(meta);
  const length = section.bars * barTicks;
  const energy = ENERGY[section.type];
  const out: Omit<Arrangement, 'melody'> = { piano: [], bass: [], drums: [], pad: [] };
  const chords = section.chords.filter((c) => c.tick < length && parseChord(c.symbol));
  // Chords follow the song's chord octave (C3 by default puts the piano from G3).
  const lift = chordLow(meta) - 48;

  // Places a bar's rhythm, also starting a note wherever a chord changes between positions.
  const place = (positions: [number, number][], barStart: number) => {
    const events = positions.map(([b, d]) => ({ tick: barStart + Math.round(b * m.beat), dur: Math.round(d * m.beat) }));
    for (const c of chords) {
      if (c.tick >= barStart && c.tick < barStart + barTicks && !events.some((e) => e.tick === c.tick)) {
        events.push({ tick: c.tick, dur: m.beat * (m.compound ? 3 : 1) });
      }
    }
    events.sort((a, b) => a.tick - b.tick);
    return events.flatMap((e) => {
      const chord = chordAt(chords, e.tick);
      if (!chord) return [];
      const end = Math.min(e.tick + e.dur, chord.tick + chord.dur, length);
      return end > e.tick ? [{ tick: e.tick, dur: end - e.tick, chord: chord.symbol }] : [];
    });
  };

  for (let bar = 0; bar < section.bars; bar++) {
    const barStart = bar * barTicks;
    const barHasChord = chords.some((c) => c.tick < barStart + barTicks && c.tick + c.dur > barStart);
    if (!barHasChord) continue;

    // Drums.
    if (!(style === 'folk' && energy < 0.8)) {
      for (const [b, sound, vel] of drumBar(m, style, energy)) {
        const tick = barStart + Math.round(b * m.beat);
        out.drums.push({ tick, dur: Math.round(m.beat / 2), pitch: sound, velocity: Math.min(1, vel * (0.6 + 0.4 * energy)) });
      }
      if (bar === 0 && energy >= 1) out.drums.push({ tick: barStart, dur: m.beat, pitch: DRUM.crash, velocity: 0.7 });
    }

    // Bass.
    place(rhythm(m, style, 'bass'), barStart).forEach((e, i) => {
      const root = rootPitch(e.chord, 36);
      if (root === null) return;
      // Folk bass alternates root and fifth.
      const pitch = style === 'folk' && i % 2 === 1 ? root + 7 : root;
      out.bass.push({ tick: e.tick, dur: Math.round(e.dur * 0.9), pitch, velocity: 0.75 * (0.7 + 0.3 * energy) });
    });

    // Piano.
    const pianoEvents = place(rhythm(m, style, 'piano'), barStart);
    pianoEvents.forEach((e, i) => {
      const voicing = chordPitches(e.chord, 55 + lift);
      if (style === 'folk') {
        // Picked pattern: low note, then up and down through the chord.
        const order = [0, 1, 2, 1].map((k) => voicing[k % voicing.length]);
        const pitch = order[i % order.length];
        out.piano.push({ tick: e.tick, dur: e.dur, pitch, velocity: 0.55 * (0.7 + 0.3 * energy) });
      } else {
        for (const pitch of voicing) out.piano.push({ tick: e.tick, dur: Math.round(e.dur * 0.9), pitch, velocity: 0.5 * (0.7 + 0.3 * energy) });
      }
    });
  }

  // Pad: each chord held, soft and high. Pop and rock always; folk only in the bigger sections.
  if (style !== 'folk' || energy >= 0.8) {
    for (const c of chords) {
      const end = Math.min(c.tick + c.dur, length);
      for (const pitch of chordPitches(c.symbol, 60 + lift)) out.pad.push({ tick: c.tick, dur: end - c.tick, pitch, velocity: 0.3 * energy });
    }
  }
  return out;
}

/** The whole song in its song order: the melody plus the band. */
export function arrangeSong(song: Song): { parts: Arrangement; length: number } {
  const parts: Arrangement = { melody: [], piano: [], bass: [], drums: [], pad: [] };
  const sections = new Map(song.sections.map((s) => [s.id, s]));
  const barTicks = ticksPerBar(song.meta);
  const style = styleFor(song.meta.genre);
  let offset = 0;
  for (const id of song.form) {
    const section = sections.get(id);
    if (!section) continue;
    const band = arrangeSection(section, song.meta, style);
    for (const n of section.melody) parts.melody.push({ tick: offset + n.tick, dur: n.dur, pitch: n.pitch, velocity: 0.85 });
    for (const part of ['piano', 'bass', 'drums', 'pad'] as const) {
      for (const n of band[part]) parts[part].push({ ...n, tick: offset + n.tick });
    }
    offset += section.bars * barTicks;
  }
  // End on the song's last chord, held for a bar, so the band doesn't just stop.
  const last = sections.get(song.form[song.form.length - 1] ?? '');
  const lastChord = last && [...last.chords].filter((c) => parseChord(c.symbol) && c.tick < last.bars * barTicks).sort((a, b) => a.tick - b.tick).pop();
  if (lastChord) {
    const at = offset;
    const lift = chordLow(song.meta) - 48;
    for (const pitch of chordPitches(lastChord.symbol, 55 + lift)) parts.piano.push({ tick: at, dur: barTicks, pitch, velocity: 0.5 });
    for (const pitch of chordPitches(lastChord.symbol, 60 + lift)) parts.pad.push({ tick: at, dur: barTicks, pitch, velocity: 0.3 });
    const root = rootPitch(lastChord.symbol, 36);
    if (root !== null) parts.bass.push({ tick: at, dur: barTicks, pitch: root, velocity: 0.7 });
    if (style !== 'folk') {
      parts.drums.push({ tick: at, dur: barTicks, pitch: DRUM.kick, velocity: 0.8 });
      parts.drums.push({ tick: at, dur: barTicks, pitch: DRUM.crash, velocity: 0.6 });
    }
    offset += barTicks;
  }
  return { parts, length: offset };
}
