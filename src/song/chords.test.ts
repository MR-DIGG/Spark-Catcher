import { describe, expect, it } from 'vitest';
import { chordsByBar, chordsFromBars, setBarChord } from './chords';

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
