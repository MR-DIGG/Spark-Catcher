import { describe, expect, it } from 'vitest';
import { isInScale, parseKey, parsePitchClass, pitchName, pitchToFrequency, scalePitchClasses } from './theory';

describe('music theory helpers', () => {
  it('reads note names', () => {
    expect(parsePitchClass('C')).toBe(0);
    expect(parsePitchClass('F#')).toBe(6);
    expect(parsePitchClass('Bb')).toBe(10);
    expect(parsePitchClass('H')).toBeNull();
  });

  it('reads keys and knows which use flats', () => {
    expect(parseKey('A minor')).toEqual({ tonic: 9, mode: 'minor', flats: false });
    expect(parseKey('Eb major')).toEqual({ tonic: 3, mode: 'major', flats: true });
    expect(parseKey('F major')?.flats).toBe(true);
    expect(parseKey('D minor')?.flats).toBe(true);
    expect(parseKey('E minor')?.flats).toBe(false);
    expect(parseKey('')).toBeNull();
  });

  it('builds major and minor scales', () => {
    expect(scalePitchClasses(parseKey('C major')!)).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(scalePitchClasses(parseKey('A minor')!)).toEqual([9, 11, 0, 2, 4, 5, 7]);
    expect(scalePitchClasses(parseKey('G major')!)).toContain(6); // F#
  });

  it('checks whether a pitch fits the key in any octave', () => {
    const g = parseKey('G major')!;
    expect(isInScale(66, g)).toBe(true); // F#4
    expect(isInScale(65, g)).toBe(false); // F4
    expect(isInScale(30, g)).toBe(true); // F#1
  });

  it('names pitches', () => {
    expect(pitchName(60)).toBe('C4');
    expect(pitchName(70)).toBe('A#4');
    expect(pitchName(70, true)).toBe('Bb4');
    expect(pitchToFrequency(69)).toBe(440);
  });
});
