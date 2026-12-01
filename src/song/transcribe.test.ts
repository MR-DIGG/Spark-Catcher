import { describe, expect, it } from 'vitest';
import { frequencyToPitch, trackPitch } from '../audio/pitch';
import { TICKS_PER_BEAT } from './model';
import { notesToGrid, segmentNotes, transcribe } from './transcribe';

const RATE = 16000;

interface Tone {
  /** MIDI pitch, may be fractional (for an out-of-tune singer). 0 = silence. */
  pitch: number;
  seconds: number;
  /** Seconds of fade-out at the end, for notes sung separately. */
  release?: number;
}

/** A voice-like test signal: a tone with a few overtones, with a little noise. */
function synth(tones: Tone[]): Float32Array {
  const total = tones.reduce((s, t) => s + t.seconds, 0);
  const out = new Float32Array(Math.ceil(total * RATE));
  let pos = 0;
  let phase = 0;
  let seed = 1;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  for (const t of tones) {
    const n = Math.round(t.seconds * RATE);
    const freq = 440 * 2 ** ((t.pitch - 69) / 12);
    const attack = Math.round(0.01 * RATE);
    const release = Math.round((t.release ?? 0) * RATE);
    for (let i = 0; i < n && pos + i < out.length; i++) {
      let v = 0;
      if (t.pitch > 0) {
        phase += (2 * Math.PI * freq) / RATE;
        v = 0.5 * Math.sin(phase) + 0.25 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase) + 0.06 * Math.sin(4 * phase);
        const env = Math.min(1, i / attack, release ? (n - i) / release : 1);
        v *= 0.4 * env;
      }
      out[pos + i] = v + 0.002 * noise();
    }
    pos += n;
  }
  return out;
}

describe('trackPitch', () => {
  it.each([82.41, 110, 220, 261.63, 440, 880])('finds a steady %s Hz tone within 1%%', (freq) => {
    const pitch = frequencyToPitch(freq);
    const frames = trackPitch(synth([{ pitch, seconds: 0.5 }]), RATE);
    const voiced = frames.filter((f) => f.freq !== null);
    expect(voiced.length).toBeGreaterThan(frames.length * 0.9);
    for (const f of voiced) expect(Math.abs(f.freq! / freq - 1)).toBeLessThan(0.01);
    expect(voiced[10].confidence).toBeGreaterThan(0.9);
  });

  it('reports silence as unpitched', () => {
    const frames = trackPitch(synth([{ pitch: 0, seconds: 0.3 }]), RATE);
    expect(frames.every((f) => f.freq === null)).toBe(true);
  });
});

describe('transcribe', () => {
  // 120 beats per minute: a quarter note is 0.5 s.
  const opts = { tempo: 120, startAt: 0, grid: TICKS_PER_BEAT / 4, length: TICKS_PER_BEAT * 8 };
  const q = TICKS_PER_BEAT;

  it('turns separately sung quarter notes into the right notes on the beat', () => {
    const melody = [60, 62, 64, 67].map((pitch) => ({ pitch, seconds: 0.5, release: 0.08 }));
    const result = transcribe(trackPitch(synth(melody), RATE), opts);
    expect(result.notes.map((n) => n.pitch)).toEqual([60, 62, 64, 67]);
    expect(result.notes.map((n) => n.tick)).toEqual([0, q, 2 * q, 3 * q]);
    for (const n of result.notes) {
      expect(n.dur).toBeGreaterThanOrEqual(q - opts.grid);
      expect(n.dur).toBeLessThanOrEqual(q);
      expect(n.unsure).toBeUndefined();
    }
  });

  it('splits smoothly joined (legato) notes where the pitch changes', () => {
    const melody = [{ pitch: 0, seconds: 0.5 }, ...[64, 65, 67, 64].map((pitch) => ({ pitch, seconds: 0.5 }))];
    const result = transcribe(trackPitch(synth(melody), RATE), opts);
    expect(result.notes.map((n) => [n.tick, n.pitch])).toEqual([
      [q, 64],
      [2 * q, 65],
      [3 * q, 67],
      [4 * q, 64],
    ]);
  });

  it('corrects for a singer who is 30 cents flat', () => {
    const melody = [57, 59, 60, 62, 64].map((p) => ({ pitch: p - 0.3, seconds: 0.5, release: 0.08 }));
    const result = transcribe(trackPitch(synth(melody), RATE), opts);
    expect(result.notes.map((n) => n.pitch)).toEqual([57, 59, 60, 62, 64]);
    expect(result.tuningCents).toBeGreaterThanOrEqual(-35);
    expect(result.tuningCents).toBeLessThanOrEqual(-25);
  });

  it('hears the same note sung twice as two notes', () => {
    const melody = [
      { pitch: 67, seconds: 0.5, release: 0.15 },
      { pitch: 67, seconds: 0.5, release: 0.15 },
    ];
    const result = transcribe(trackPitch(synth(melody), RATE), opts);
    expect(result.notes.map((n) => [n.tick, n.pitch])).toEqual([
      [0, 67],
      [q, 67],
    ]);
  });

  it('puts the first note of a clip without a count-in on the first beat', () => {
    const melody = [
      { pitch: 0, seconds: 0.37 },
      { pitch: 65, seconds: 0.5, release: 0.08 },
      { pitch: 69, seconds: 0.5, release: 0.08 },
    ];
    const result = transcribe(trackPitch(synth(melody), RATE), { ...opts, startAt: null });
    expect(result.notes.map((n) => [n.tick, n.pitch])).toEqual([
      [0, 65],
      [q, 69],
    ]);
  });

  it('leaves out what was sung during the count-in and moves the rest to the start', () => {
    const melody = [
      { pitch: 72, seconds: 0.5, release: 0.08 },
      { pitch: 0, seconds: 1.5 },
      { pitch: 60, seconds: 0.5, release: 0.08 },
    ];
    const result = transcribe(trackPitch(synth(melody), RATE), { ...opts, startAt: 2 });
    expect(result.notes.map((n) => [n.tick, n.pitch])).toEqual([[0, 60]]);
  });
});

describe('notesToGrid', () => {
  const opts = { tempo: 60, startAt: 0, grid: TICKS_PER_BEAT, length: TICKS_PER_BEAT * 4 };

  it('keeps the more certain of two notes that snap to the same place, and marks unsure notes', () => {
    const notes = notesToGrid(
      [
        { start: 0, end: 0.3, pitch: 60, confidence: 0.4 },
        { start: 0.4, end: 1, pitch: 62, confidence: 0.5 },
        { start: 1, end: 3, pitch: 64, confidence: 0.9 },
      ],
      opts,
    );
    expect(notes).toEqual([
      { tick: 0, dur: TICKS_PER_BEAT, pitch: 62, unsure: true },
      { tick: TICKS_PER_BEAT, dur: 2 * TICKS_PER_BEAT, pitch: 64 },
    ]);
  });

  it('shortens a note that runs into the next and drops notes past the end', () => {
    const notes = notesToGrid(
      [
        { start: 0, end: 2.2, pitch: 60, confidence: 1 },
        { start: 1, end: 2, pitch: 62, confidence: 1 },
        { start: 4.2, end: 5, pitch: 64, confidence: 1 },
      ],
      opts,
    );
    expect(notes.map((n) => [n.tick, n.dur])).toEqual([
      [0, TICKS_PER_BEAT],
      [TICKS_PER_BEAT, TICKS_PER_BEAT],
    ]);
  });

  it('returns nothing for an empty recording', () => {
    expect(segmentNotes([]).notes).toEqual([]);
  });
});
