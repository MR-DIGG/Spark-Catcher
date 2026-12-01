/**
 * Turning a pitch track (see audio/pitch.ts) into notes on the beat grid.
 *
 * The steps, in order:
 * 1. Smooth the pitch track, so a single wrong slice (often an octave jump)
 *    does not split a note.
 * 2. Work out how far the singer is from standard tuning overall, for example
 *    30 cents flat, and correct for it, so notes round to the intended pitch.
 * 3. Cut the track into notes wherever the voice stops, gets much quieter, or
 *    moves to a new pitch and stays there.
 * 4. Give each note one pitch (the median of its slices) and a confidence.
 * 5. Snap note starts and ends to the beat grid of the song.
 */
import { frequencyToPitch, type PitchFrame } from '../audio/pitch';
import { TICKS_PER_BEAT, type Note } from './model';
import { HIGHEST_PITCH, LOWEST_PITCH, snapNearest } from './melody';

/** A note in seconds, before it is put on the grid. */
export interface HeardNote {
  start: number;
  end: number;
  /** MIDI pitch, rounded, after tuning correction. */
  pitch: number;
  /** 0 to 1: how sure the app is about this note's pitch. */
  confidence: number;
}

/** One point of the sung pitch line drawn behind the piano roll. */
export interface TracePoint {
  tick: number;
  /** Fractional MIDI pitch after tuning correction, or null where nothing was sung. */
  pitch: number | null;
}

export interface TranscribeResult {
  notes: Note[];
  /** How far the singer was from standard tuning, in cents (100 cents = 1 semitone). Negative is flat. */
  tuningCents: number;
  /** Number of notes heard before snapping to the grid. */
  heard: number;
}

/** Notes below this confidence are marked unsure. */
export const UNSURE_BELOW = 0.6;

const MIN_NOTE_SECONDS = 0.08;
/** Pitch change, in semitones, that may start a new note. */
const CHANGE_SEMITONES = 0.7;
/** Slices the new pitch must hold before a new note starts. */
const CHANGE_FRAMES = 3;
/** Silent slices that end a note. */
const GAP_FRAMES = 3;
/** A note ends where loudness drops below this share of the note's loudest point. */
const DIP_RATIO = 0.3;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Fractional MIDI pitch for each voiced slice, smoothed with a 5-slice median. */
export function smoothPitches(frames: PitchFrame[]): (number | null)[] {
  const raw = frames.map((f) => (f.freq === null ? null : frequencyToPitch(f.freq)));
  return raw.map((p, i) => {
    if (p === null) return null;
    const near: number[] = [];
    for (let j = i - 2; j <= i + 2; j++) {
      const q = raw[j];
      if (q !== null && q !== undefined) near.push(q);
    }
    return median(near);
  });
}

/**
 * The singer's overall tuning offset in semitones (-0.5 to 0.5), found as
 * the average of how far each slice is from the nearest semitone. It is a
 * circular average, so being 0.45 sharp and 0.45 flat do not cancel out to 0
 * but are seen as being near the half-way point.
 */
export function tuningOffset(pitches: (number | null)[], weights: number[]): number {
  let x = 0;
  let y = 0;
  let count = 0;
  pitches.forEach((p, i) => {
    if (p === null) return;
    const angle = 2 * Math.PI * (p - Math.round(p));
    x += weights[i] * Math.cos(angle);
    y += weights[i] * Math.sin(angle);
    count++;
  });
  if (count < 10 || (x === 0 && y === 0)) return 0;
  return Math.atan2(y, x) / (2 * Math.PI);
}

/** Steps 1 to 4: cuts the pitch track into notes, in seconds. */
export function segmentNotes(frames: PitchFrame[]): { notes: HeardNote[]; tuning: number; pitches: (number | null)[] } {
  if (frames.length === 0) return { notes: [], tuning: 0, pitches: [] };
  const hop = frames.length > 1 ? frames[1].time - frames[0].time : 0.01;
  const smoothed = smoothPitches(frames);
  const tuning = tuningOffset(
    smoothed,
    frames.map((f) => f.confidence),
  );
  const pitches = smoothed.map((p) => (p === null ? null : p - tuning));

  const notes: HeardNote[] = [];
  let current: number[] = []; // frame indexes in the note
  let peak = 0;
  let gap = 0;
  let pending: number[] = []; // frames that moved away from the note's pitch

  const finish = (indexes: number[]) => {
    if (indexes.length === 0) return;
    const start = frames[indexes[0]].time - hop / 2;
    const end = frames[indexes[indexes.length - 1]].time + hop / 2;
    if (end - start < MIN_NOTE_SECONDS) return;
    const values = indexes.map((i) => pitches[i] as number);
    const center = median(values);
    const pitch = Math.round(center);
    const steady = values.filter((v) => Math.abs(v - pitch) < 0.5).length / values.length;
    const meanConfidence = indexes.reduce((sum, i) => sum + frames[i].confidence, 0) / indexes.length;
    // Halfway between two semitones is the least sure place to be.
    const offPitch = 1 - Math.min(1, Math.abs(center - pitch) * 2) * 0.5;
    notes.push({ start, end, pitch, confidence: meanConfidence * steady * offPitch });
  };

  const startNew = (indexes: number[]) => {
    current = indexes;
    peak = Math.max(0, ...indexes.map((i) => frames[i].rms));
    pending = [];
    gap = 0;
  };

  // After a note ends on a loudness dip, the loudness of that dip. The next
  // note starts only once the voice gets clearly louder again, so the fading
  // end of a note is not taken for a new one.
  let dip = 0;

  for (let i = 0; i < frames.length; i++) {
    const p = pitches[i];
    const quiet = current.length > 0 && frames[i].rms < peak * DIP_RATIO;
    if (p === null || quiet) {
      if (p === null) dip = 0;
      gap++;
      if (gap >= GAP_FRAMES || quiet) {
        finish(current);
        startNew([]);
        if (quiet) dip = frames[i].rms;
      }
      continue;
    }
    gap = 0;
    if (current.length === 0) {
      if (dip > 0 && frames[i].rms < dip * 1.5) {
        dip = Math.min(dip, frames[i].rms);
        continue;
      }
      dip = 0;
      startNew([i]);
      continue;
    }
    const center = median(current.map((j) => pitches[j] as number));
    if (Math.abs(p - center) < CHANGE_SEMITONES) {
      current.push(...pending, i);
      pending = [];
      peak = Math.max(peak, frames[i].rms);
      continue;
    }
    // The pitch moved. Wait to see whether it stays at the new pitch.
    if (pending.length > 0 && Math.abs(p - (pitches[pending[0]] as number)) >= CHANGE_SEMITONES) {
      // Moved again: the earlier slices were a slide or a glitch. Drop them.
      pending = [];
    }
    pending.push(i);
    if (pending.length >= CHANGE_FRAMES) {
      // The new note really began where the voice crossed half-way from the
      // old pitch to the new one, which can be before the pitch settled
      // (a singer slides between notes). Move the boundary back to there.
      const target = median(pending.map((j) => pitches[j] as number));
      let boundary = pending[0];
      for (let j = pending[0] - 1; j > current[0]; j--) {
        const q = pitches[j];
        if (q === null || Math.abs(q - target) >= Math.abs(q - center)) break;
        boundary = j;
      }
      const moved: number[] = [];
      for (let j = boundary; j <= i; j++) if (pitches[j] !== null) moved.push(j);
      finish(current.filter((j) => j < boundary));
      startNew(moved);
    }
  }
  finish(current);
  return { notes, tuning, pitches };
}

export interface GridOptions {
  /** Song tempo in quarter notes per minute. */
  tempo: number;
  /**
   * Time in the recording, in seconds, where the section starts (after any
   * count-in). null puts the first note heard on the first beat, for a clip
   * recorded without a count-in.
   */
  startAt: number | null;
  /** Grid to snap to, in ticks. */
  grid: number;
  /** Length of the section, in ticks. Notes past the end are dropped. */
  length: number;
}

/** Step 5: puts notes heard in seconds onto the beat grid. */
export function notesToGrid(heard: HeardNote[], options: GridOptions): Note[] {
  const ticksPerSecond = (options.tempo / 60) * TICKS_PER_BEAT;
  const { grid, length } = options;
  const startAt = options.startAt ?? heard[0]?.start ?? 0;
  const placed: (Note & { confidence: number })[] = [];
  for (const h of heard) {
    const start = snapNearest((h.start - startAt) * ticksPerSecond, grid);
    let end = snapNearest((h.end - startAt) * ticksPerSecond, grid);
    if (start < 0 || start >= length) continue;
    end = Math.min(length, Math.max(end, start + grid));
    const pitch = Math.min(HIGHEST_PITCH, Math.max(LOWEST_PITCH, h.pitch));
    placed.push({ tick: start, dur: end - start, pitch, confidence: h.confidence });
  }

  // Two notes snapped to the same start: keep the more certain one.
  // A note that runs into the next one is shortened.
  const out: (Note & { confidence: number })[] = [];
  for (const n of placed.sort((a, b) => a.tick - b.tick)) {
    const prev = out[out.length - 1];
    if (prev && prev.tick === n.tick) {
      if (n.confidence > prev.confidence) out[out.length - 1] = n;
      continue;
    }
    if (prev && prev.tick + prev.dur > n.tick) prev.dur = n.tick - prev.tick;
    out.push(n);
  }
  return out.map(({ confidence, ...note }) => (confidence < UNSURE_BELOW ? { ...note, unsure: true } : note));
}

/** All steps: pitch track in, notes on the grid out. */
export function transcribe(
  frames: PitchFrame[],
  options: GridOptions,
): TranscribeResult & { startAt: number; trace: TracePoint[] } {
  const { notes, tuning, pitches } = segmentNotes(frames);
  const startAt = options.startAt ?? notes[0]?.start ?? 0;
  const ticksPerSecond = (options.tempo / 60) * TICKS_PER_BEAT;
  const trace = frames.map((f, i) => ({ tick: (f.time - startAt) * ticksPerSecond, pitch: pitches[i] }));
  return {
    notes: notesToGrid(notes, { ...options, startAt }),
    tuningCents: Math.round(tuning * 100),
    heard: notes.length,
    startAt,
    trace,
  };
}
