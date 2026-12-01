import { describe, expect, it } from 'vitest';
import { pitchForKey } from './keyboard';
import { parseKey } from './theory';

describe('typing notes', () => {
  it('works like a piano without scale lock', () => {
    expect(pitchForKey('a', 4, null, false)).toBe(60);
    expect(pitchForKey('w', 4, null, false)).toBe(61);
    expect(pitchForKey('k', 4, null, false)).toBe(72);
    expect(pitchForKey('A', 3, null, false)).toBe(48);
    expect(pitchForKey('q', 4, null, false)).toBeNull();
  });

  it('plays the scale from the key note with scale lock', () => {
    const a = parseKey('A minor')!;
    const keys = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'];
    expect(keys.map((k) => pitchForKey(k, 4, a, true))).toEqual([69, 71, 72, 74, 76, 77, 79, 81]);
    expect(pitchForKey('w', 4, a, true)).toBeNull();
  });
});
