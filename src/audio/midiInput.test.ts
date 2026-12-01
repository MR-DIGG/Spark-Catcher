import { describe, expect, it } from 'vitest';
import { noteOnPitch } from './midiInput';

describe('MIDI keyboard messages', () => {
  it('reads key presses on any channel', () => {
    expect(noteOnPitch([0x90, 60, 100])).toBe(60);
    expect(noteOnPitch([0x93, 64, 1])).toBe(64);
  });

  it('ignores key releases and other messages', () => {
    expect(noteOnPitch([0x90, 60, 0])).toBeNull(); // note on with velocity 0 means release
    expect(noteOnPitch([0x80, 60, 64])).toBeNull(); // note off
    expect(noteOnPitch([0xb0, 64, 127])).toBeNull(); // sustain pedal
    expect(noteOnPitch([0xf8])).toBeNull(); // clock
  });
});
