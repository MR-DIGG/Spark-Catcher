import { describe, expect, it } from 'vitest';
import { countSyllables, lineSyllables, splitLyrics, splitWord } from './syllables';

describe('countSyllables', () => {
  it.each([
    ['love', 1],
    ['loved', 1],
    ['wanted', 2],
    ['makes', 1],
    ['wishes', 2],
    ['little', 2],
    ['table', 2],
    ['beautiful', 3],
    ['yesterday', 3],
    ['tonight', 2],
    ['heart', 1],
    ['every', 3],
    ['the', 1],
    ['ev-ery', 2],
  ])('%s has %i', (word, n) => {
    expect(countSyllables(word)).toBe(n);
  });
});

describe('splitWord', () => {
  it.each([
    ['twinkle', ['twin-', 'kle']],
    ['little', ['lit-', 'tle']],
    ['winter', ['win-', 'ter']],
    ['tiger', ['ti-', 'ger']],
    ['mother', ['mo-', 'ther']],
    ['singing', ['sing-', 'ing']],
    ['love', ['love']],
    ['Tonight,', ['To-', 'night,']],
    ['ev-ery', ['ev-', 'ery']],
  ])('%s', (word, parts) => {
    expect(splitWord(word)).toEqual(parts);
  });
});

describe('splitLyrics', () => {
  it('splits a line into syllables for the notes', () => {
    expect(splitLyrics('Twinkle twinkle little star')).toEqual(['Twin-', 'kle', 'twin-', 'kle', 'lit-', 'tle', 'star']);
    expect(lineSyllables('Twinkle twinkle little star')).toBe(7);
  });
});
