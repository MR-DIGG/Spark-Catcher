import { describe, expect, it } from 'vitest';
import { trackPitch } from '../audio/pitch';
import { randomMelody, singMelody, VOICE_RATE } from '../test/voice';
import { segmentNotes } from './transcribe';
import { beatFromTaps, detectBeat, sameTempo, startBeforeFirstNote } from './tempo';

describe('beatFromTaps', () => {
  it('finds tempo and bar 1 from slightly uneven taps', () => {
    const taps = [1.0, 1.61, 2.19, 2.8, 3.42, 3.99, 4.6];
    const b = beatFromTaps(taps)!;
    expect(b.bpm).toBeGreaterThan(97);
    expect(b.bpm).toBeLessThan(103);
    expect(Math.abs(b.firstBeat - 1)).toBeLessThan(0.05);
  });

  it('copes with a missed tap', () => {
    const b = beatFromTaps([0.5, 1.0, 1.5, 2.5, 3.0, 3.5])!;
    expect(b.bpm).toBeCloseTo(120, 0);
  });

  it('needs at least four taps', () => {
    expect(beatFromTaps([0, 0.5, 1])).toBeNull();
  });
});

describe('detectBeat on 30 sung melodies', () => {
  it('finds the tempo (or double or half of it) for most of them', () => {
    let exact = 0;
    let octave = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { notes, style, tempo } = randomMelody(seed);
      const { samples } = singMelody(notes, style, seed);
      const heard = segmentNotes(trackPitch(samples, VOICE_RATE)).notes;
      const beat = detectBeat(heard.map((h) => ({ time: h.start, weight: h.confidence * Math.min(1, h.end - h.start) })));
      if (beat && sameTempo(beat.bpm, tempo)) exact++;
      if (beat && sameTempo(beat.bpm, tempo, true)) octave++;
    }
    expect(octave).toBeGreaterThanOrEqual(28);
    expect(exact).toBeGreaterThanOrEqual(24);
  }, 60000);
});

describe('startBeforeFirstNote', () => {
  it('keeps bar 1 when the first note is on or after it', () => {
    expect(startBeforeFirstNote(2, 2.01, 2, 0.05)).toBe(2);
    expect(startBeforeFirstNote(2, 1.97, 2, 0.05)).toBe(2);
  });

  it('moves bar 1 back by whole bars to take in notes sung before it', () => {
    expect(startBeforeFirstNote(5, 4.5, 2, 0.05)).toBe(3);
    expect(startBeforeFirstNote(5, 0.5, 2, 0.05)).toBe(-1);
  });
});
