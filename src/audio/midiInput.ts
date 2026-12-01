/**
 * Plugged-in MIDI keyboards, through the browser's Web MIDI support
 * (Chrome, Edge and Firefox; Safari does not support it yet).
 */

export type MidiStatus =
  | { kind: 'unsupported' }
  | { kind: 'denied' }
  | { kind: 'none' }
  | { kind: 'connected'; names: string[] };

/** Reads a raw MIDI message; returns the pitch for a key press, otherwise null. */
export function noteOnPitch(data: ArrayLike<number>): number | null {
  if (data.length < 3) return null;
  const command = data[0] & 0xf0;
  // A "note on" with velocity 0 is how many keyboards send "note off".
  return command === 0x90 && data[2] > 0 ? data[1] : null;
}

/**
 * Listens to every connected MIDI keyboard. Calls onNote for each key pressed
 * and onStatus whenever keyboards are connected or disconnected.
 * Returns a function that stops listening.
 */
export async function listenToMidi(
  onNote: (pitch: number) => void,
  onStatus: (status: MidiStatus) => void,
): Promise<() => void> {
  if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
    onStatus({ kind: 'unsupported' });
    return () => {};
  }
  let access: MIDIAccess;
  try {
    access = await navigator.requestMIDIAccess();
  } catch {
    onStatus({ kind: 'denied' });
    return () => {};
  }
  const handler = (e: MIDIMessageEvent) => {
    const pitch = e.data ? noteOnPitch(e.data) : null;
    if (pitch !== null) onNote(pitch);
  };
  const attach = () => {
    const names: string[] = [];
    access.inputs.forEach((input) => {
      input.onmidimessage = handler;
      names.push(input.name || 'MIDI keyboard');
    });
    onStatus(names.length ? { kind: 'connected', names } : { kind: 'none' });
  };
  attach();
  access.onstatechange = attach;
  return () => {
    access.onstatechange = null;
    access.inputs.forEach((input) => {
      input.onmidimessage = null;
    });
  };
}
