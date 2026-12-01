/**
 * Accuracy benchmark for M2: 30 synthetic sung melodies with vibrato,
 * scoops, legato, out-of-tune singing, consonants and noise. The target from
 * the plan is a note F-measure of at least 0.7.
 */
import { describe, expect, it } from 'vitest';
import { trackPitch } from '../audio/pitch';
import { randomMelody, singMelody, VOICE_RATE } from '../test/voice';
import { noteFMeasure } from './evaluate';
import { segmentNotes } from './transcribe';

describe('noteFMeasure', () => {
  it('matches notes within 50 ms and half a semitone, each only once', () => {
    const ref = [
      { start: 0, pitch: 60 },
      { start: 0.5, pitch: 62 },
      { start: 1, pitch: 64 },
    ];
    const est = [
      { start: 0.03, pitch: 60 },
      { start: 0.04, pitch: 60 },
      { start: 0.5, pitch: 63 },
      { start: 0.98, pitch: 64 },
    ];
    const s = noteFMeasure(ref, est);
    expect(s.matched).toBe(2);
    expect(s.precision).toBeCloseTo(0.5);
    expect(s.recall).toBeCloseTo(2 / 3);
  });
});

describe('transcription accuracy on 30 sung melodies', () => {
  it('reaches a note F-measure of at least 0.7', () => {
    const scores: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const { notes, style } = randomMelody(seed);
      const { samples, reference } = singMelody(notes, style, seed);
      const heard = segmentNotes(trackPitch(samples, VOICE_RATE)).notes;
      scores.push(noteFMeasure(reference, heard).f);
    }
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    console.log(`Note F-measure: mean ${mean.toFixed(3)}, lowest ${Math.min(...scores).toFixed(3)}`);
    console.log(scores.map((s, i) => `${i + 1}:${s.toFixed(2)}`).join(' '));
    expect(mean).toBeGreaterThanOrEqual(0.7);
  }, 60000);
});
