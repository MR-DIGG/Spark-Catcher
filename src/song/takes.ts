/**
 * A take: the recording of one section, and where bar 1 starts in it once
 * the beat is known. Pitch tracking is slow-ish, so it is done once per
 * recording and remembered.
 */
import { trackPitch, type PitchFrame } from '../audio/pitch';
import type { Recording } from '../audio/recorder';
import { TICKS_PER_BEAT } from './model';
import { segmentNotes, type HeardNote, type TracePoint } from './transcribe';
import type { Onset } from './tempo';

export interface Take {
  rec: Recording;
  /** Seconds into the recording where bar 1 starts; null until the beat is found. */
  startAt: number | null;
}

interface Analysis {
  frames: PitchFrame[];
  notes: HeardNote[];
  pitches: (number | null)[];
}

const cache = new WeakMap<Float32Array, Analysis>();

export function analyseRecording(rec: Recording): Analysis {
  let a = cache.get(rec.samples);
  if (!a) {
    const frames = trackPitch(rec.samples, rec.sampleRate);
    const { notes, pitches } = segmentNotes(frames);
    a = { frames, notes, pitches };
    cache.set(rec.samples, a);
  }
  return a;
}

export function recordingSeconds(rec: Recording): number {
  return rec.samples.length / rec.sampleRate;
}

/** Note starts for beat detection: longer, surer notes count more. */
export function onsetsOf(notes: HeardNote[]): Onset[] {
  return notes.map((n) => ({ time: n.start, weight: n.confidence * Math.min(1, n.end - n.start) }));
}

/** The sung pitch line, placed on the section's grid with bar 1 at `startAt`. */
export function traceFor(rec: Recording, startAt: number, tempo: number): TracePoint[] {
  const { frames, pitches } = analyseRecording(rec);
  const ticksPerSecond = (tempo / 60) * TICKS_PER_BEAT;
  return frames.map((f, i) => ({ tick: (f.time - startAt) * ticksPerSecond, pitch: pitches[i] }));
}
