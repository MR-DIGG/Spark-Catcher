/**
 * Lead sheet export as MusicXML, the standard file format for written music.
 * MuseScore, Sibelius, Finale, Dorico and most recording programs open it.
 *
 * The lead sheet is the song in its song order: the melody on one staff,
 * chord symbols above it, lyrics (where notes have syllables) below it, and
 * a label at the start of each section.
 */
import { parseChord } from '../music/chords';
import { parseKey } from '../music/theory';
import { TICKS_PER_BEAT, type Chord, type Note, type Song } from './model';
import { ticksPerBar } from './melody';

/** A note, or the part of a note that falls in one bar. */
export interface LayoutNote extends Note {
  /** The note started in the previous bar and carries on here. */
  fromPrevious?: boolean;
  /** The note carries on into the next bar. */
  toNext?: boolean;
}

/** One bar of the song, in song order. Ticks are from the start of the bar. */
export interface LayoutBar {
  /** Set on the first bar of each section in the song order. */
  label: string | null;
  /** True on the last bar of a section. */
  sectionEnd: boolean;
  notes: LayoutNote[];
  chords: Chord[];
}

/** The whole song, in its song order, cut into bars. Notes that cross a barline are cut too. */
export function layoutSong(song: Song): LayoutBar[] {
  const barTicks = ticksPerBar(song.meta);
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  const out: LayoutBar[] = [];
  for (const id of song.form) {
    const section = byId.get(id);
    if (!section) continue;
    // Melody, one note at a time: a note that runs into the next is shortened.
    const melody = [...section.melody].sort((a, b) => a.tick - b.tick);
    const clean = melody
      .map((n, i) => {
        const next = melody[i + 1];
        return next && n.tick + n.dur > next.tick ? { ...n, dur: next.tick - n.tick } : n;
      })
      .filter((n) => n.dur > 0);
    for (let b = 0; b < section.bars; b++) {
      const start = b * barTicks;
      const end = start + barTicks;
      const notes: LayoutNote[] = [];
      for (const n of clean) {
        const from = Math.max(start, n.tick);
        const to = Math.min(end, n.tick + n.dur);
        if (to <= from) continue;
        const piece: LayoutNote = { tick: from - start, dur: to - from, pitch: n.pitch };
        if (from > n.tick) piece.fromPrevious = true;
        if (n.tick + n.dur > to) piece.toNext = true;
        // The syllable goes with the start of the note, not its continuation.
        if (n.syllable && from === n.tick) piece.syllable = n.syllable;
        notes.push(piece);
      }
      const chords = section.chords
        .filter((c) => c.tick >= start && c.tick < end)
        .map((c) => ({ ...c, tick: c.tick - start }));
      out.push({ label: b === 0 ? section.name : null, sectionEnd: b === section.bars - 1, notes, chords });
    }
  }
  return out;
}

const DURATIONS: { ticks: number; type: string; dots: number }[] = [
  { ticks: 1920, type: 'whole', dots: 0 },
  { ticks: 1440, type: 'half', dots: 1 },
  { ticks: 960, type: 'half', dots: 0 },
  { ticks: 720, type: 'quarter', dots: 1 },
  { ticks: 480, type: 'quarter', dots: 0 },
  { ticks: 360, type: 'eighth', dots: 1 },
  { ticks: 240, type: 'eighth', dots: 0 },
  { ticks: 180, type: '16th', dots: 1 },
  { ticks: 120, type: '16th', dots: 0 },
  { ticks: 60, type: '32nd', dots: 0 },
];

/** Splits a length into note values that can be written (with dots), largest first. */
export function splitDuration(ticks: number): { ticks: number; type: string; dots: number }[] {
  const parts: { ticks: number; type: string; dots: number }[] = [];
  let left = ticks;
  while (left >= 60) {
    const d = DURATIONS.find((x) => x.ticks <= left)!;
    parts.push(d);
    left -= d.ticks;
  }
  // A tiny leftover (not on a 32nd-note grid) is added to the last part's length.
  if (left > 0 && parts.length) parts[parts.length - 1] = { ...parts[parts.length - 1], ticks: parts[parts.length - 1].ticks + left };
  return parts;
}

const STEPS = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
const SHARP_ALTER = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
const FLAT_STEPS = ['C', 'D', 'D', 'E', 'E', 'F', 'G', 'G', 'A', 'A', 'B', 'B'];
const FLAT_ALTER = [0, -1, 0, -1, 0, 0, -1, 0, -1, 0, -1, 0];

function spell(pitch: number, flats: boolean): { step: string; alter: number; octave: number } {
  const pc = ((pitch % 12) + 12) % 12;
  return {
    step: flats ? FLAT_STEPS[pc] : STEPS[pc],
    alter: flats ? FLAT_ALTER[pc] : SHARP_ALTER[pc],
    octave: Math.floor(pitch / 12) - 1,
  };
}

/** Number of sharps (positive) or flats (negative) in a key signature. */
export function keyFifths(keyText: string): number {
  const key = parseKey(keyText);
  if (!key) return 0;
  const majorTonic = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12;
  // Steps of a fifth from C: C=0, G=1, D=2 ... F=-1, Bb=-2 ...
  let fifths = (majorTonic * 7) % 12;
  if (fifths > 6 || (fifths === 6 && key.flats)) fifths -= 12;
  return fifths;
}

const KINDS: Record<string, string> = {
  '': 'major',
  m: 'minor',
  dim: 'diminished',
  aug: 'augmented',
  sus2: 'suspended-second',
  sus4: 'suspended-fourth',
  '7': 'dominant',
  maj7: 'major-seventh',
  m7: 'minor-seventh',
  '6': 'major-sixth',
  m6: 'minor-sixth',
  '9': 'dominant-ninth',
  m7b5: 'half-diminished',
  add9: 'major',
  madd9: 'minor',
  '7sus4': 'suspended-fourth',
};

/** Notes added to a basic chord kind, as MusicXML <degree> elements: [degree, alter]. */
const ADDED: Record<string, [number, number]> = {
  add9: [9, 0],
  madd9: [9, 0],
  '7sus4': [7, -1],
};

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function harmonyXml(symbol: string, offset: number): string {
  const c = parseChord(symbol);
  if (!c) return '';
  const m = /^([A-G])([#b]?)/.exec(symbol)!;
  const alter = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (
    '<harmony><root><root-step>' +
    m[1] +
    '</root-step>' +
    (alter ? `<root-alter>${alter}</root-alter>` : '') +
    `</root><kind text="${escapeXml(c.suffix)}">${KINDS[c.suffix]}</kind>` +
    (ADDED[c.suffix]
      ? `<degree><degree-value>${ADDED[c.suffix][0]}</degree-value><degree-alter>${ADDED[c.suffix][1]}</degree-alter><degree-type>add</degree-type></degree>`
      : '') +
    (offset ? `<offset>${offset}</offset>` : '') +
    '</harmony>'
  );
}

/** The song as a MusicXML lead sheet (uncompressed .musicxml). */
export function songToMusicXml(song: Song): string {
  const key = parseKey(song.meta.key);
  const flats = key?.flats ?? false;
  const [beats, beatType] = song.meta.timeSignature;
  const barTicks = ticksPerBar(song.meta);
  const bars = layoutSong(song);
  const measures: string[] = [];
  /** The last syllable written ended with a hyphen: the word is not finished. */
  let wordGoesOn = false;

  bars.forEach((bar, i) => {
    let x = `<measure number="${i + 1}">`;
    if (i === 0) {
      x +=
        `<attributes><divisions>${TICKS_PER_BEAT}</divisions>` +
        `<key><fifths>${keyFifths(song.meta.key)}</fifths><mode>${key?.mode ?? 'major'}</mode></key>` +
        `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>` +
        '<clef><sign>G</sign><line>2</line></clef></attributes>' +
        '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>' +
        `<per-minute>${song.meta.tempo}</per-minute></metronome></direction-type><sound tempo="${song.meta.tempo}"/></direction>`;
    }
    if (bar.label) {
      x += `<direction placement="above"><direction-type><rehearsal>${escapeXml(bar.label)}</rehearsal></direction-type></direction>`;
    }

    // Events: notes and the rests between them.
    const events: { tick: number; dur: number; note: LayoutNote | null }[] = [];
    let pos = 0;
    for (const n of bar.notes) {
      if (n.tick > pos) events.push({ tick: pos, dur: n.tick - pos, note: null });
      events.push({ tick: n.tick, dur: n.dur, note: n });
      pos = n.tick + n.dur;
    }
    if (pos < barTicks) events.push({ tick: pos, dur: barTicks - pos, note: null });

    const chords = [...bar.chords].sort((a, b) => a.tick - b.tick);
    let chordIndex = 0;

    if (bar.notes.length === 0) {
      // A bar with no melody: one whole-bar rest, with the bar's chords over it.
      while (chordIndex < chords.length) x += harmonyXml(chords[chordIndex].symbol, chords[chordIndex++].tick);
      x += `<note><rest measure="yes"/><duration>${barTicks}</duration><voice>1</voice></note>`;
    } else {
      events.forEach((ev) => {
        const parts = splitDuration(ev.dur);
        let partStart = ev.tick;
        parts.forEach((part, k) => {
          // Chord symbols go just before the note or rest they start on.
          while (chordIndex < chords.length && chords[chordIndex].tick < partStart + part.ticks) {
            x += harmonyXml(chords[chordIndex].symbol, Math.max(0, chords[chordIndex].tick - partStart));
            chordIndex++;
          }
          x += '<note>';
          if (ev.note) {
            const s = spell(ev.note.pitch, flats);
            x += `<pitch><step>${s.step}</step>${s.alter ? `<alter>${s.alter}</alter>` : ''}<octave>${s.octave}</octave></pitch>`;
          } else {
            x += '<rest/>';
          }
          x += `<duration>${part.ticks}</duration>`;
          const tieStop = !!ev.note && (k > 0 || !!ev.note.fromPrevious);
          const tieStart = !!ev.note && (k < parts.length - 1 || !!ev.note.toNext);
          if (tieStop) x += '<tie type="stop"/>';
          if (tieStart) x += '<tie type="start"/>';
          x += `<voice>1</voice><type>${part.type}</type>${'<dot/>'.repeat(part.dots)}`;
          if (tieStop || tieStart) {
            x += '<notations>' + (tieStop ? '<tied type="stop"/>' : '') + (tieStart ? '<tied type="start"/>' : '') + '</notations>';
          }
          if (ev.note?.syllable && k === 0 && !tieStop) {
            // "twin-" begins a word that the next syllable continues.
            const continues = ev.note.syllable.endsWith('-');
            const syllabic = wordGoesOn ? (continues ? 'middle' : 'end') : continues ? 'begin' : 'single';
            wordGoesOn = continues;
            x += `<lyric number="1"><syllabic>${syllabic}</syllabic><text>${escapeXml(ev.note.syllable.replace(/-$/, ''))}</text></lyric>`;
          }
          x += '</note>';
          partStart += part.ticks;
        });
      });
    }

    if (i === bars.length - 1) x += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
    else if (bar.sectionEnd) x += '<barline location="right"><bar-style>light-light</bar-style></barline>';
    x += '</measure>';
    measures.push(x);
  });

  if (measures.length === 0) {
    measures.push(
      `<measure number="1"><attributes><divisions>${TICKS_PER_BEAT}</divisions><key><fifths>0</fifths></key>` +
        `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>` +
        `<note><rest measure="yes"/><duration>${barTicks}</duration><voice>1</voice></note></measure>`,
    );
  }

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    '<score-partwise version="4.0">' +
    `<work><work-title>${escapeXml(song.title)}</work-title></work>` +
    '<identification><encoding><software>Spark Catcher</software></encoding></identification>' +
    '<part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>' +
    `<part id="P1">${measures.join('')}</part></score-partwise>\n`
  );
}
