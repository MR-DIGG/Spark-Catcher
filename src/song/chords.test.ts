import { describe, expect, it } from 'vitest';
import { chordsByBar, chordsFromBars, readBars, setBarChord, splitPoint, writeBars } from './chords';

describe('chords by bar', () => {
  it('converts between chords and a list per bar', () => {
    const chords = chordsFromBars(['C', '', 'G', 'Am'], 1920);
    expect(chords).toEqual([
      { tick: 0, dur: 1920, symbol: 'C' },
      { tick: 3840, dur: 1920, symbol: 'G' },
      { tick: 5760, dur: 1920, symbol: 'Am' },
    ]);
    expect(chordsByBar(chords, 4, 1920)).toEqual(['C', '', 'G', 'Am']);
  });

  it('sets and clears one bar', () => {
    let chords = setBarChord([], 4, 1920, 1, 'F');
    expect(chordsByBar(chords, 4, 1920)).toEqual(['', 'F', '', '']);
    chords = setBarChord(chords, 4, 1920, 1, '');
    expect(chords).toEqual([]);
  });
});

describe('split bars', () => {
  const BAR = 1920;
  const half = splitPoint(4, 480);

  it('splits 4/4 on beat 3 and 3/4 before beat 3', () => {
    expect(half).toBe(960);
    expect(splitPoint(3, 480)).toBe(960);
  });

  it('reads and writes one or two chords per bar', () => {
    const chords = [
      { tick: 0, dur: BAR, symbol: 'C' },
      { tick: BAR, dur: 960, symbol: 'F' },
      { tick: BAR + 960, dur: 960, symbol: 'G' },
    ];
    const bars = readBars(chords, 3, BAR, half);
    expect(bars).toEqual([
      { split: false, first: 'C', second: '' },
      { split: true, first: 'F', second: 'G' },
      { split: false, first: '', second: '' },
    ]);
    expect(writeBars(bars, BAR, half)).toEqual(chords);
  });

  it('keeps a split bar with only its second half filled', () => {
    const chords = [{ tick: 960, dur: 960, symbol: 'Am' }];
    const bars = readBars(chords, 1, BAR, half);
    expect(bars[0]).toEqual({ split: true, first: '', second: 'Am' });
    expect(writeBars(bars, BAR, half)).toEqual(chords);
  });
});
