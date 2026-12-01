/**
 * Sound: plays single notes while editing, and plays a section back.
 *
 * Tone.js is loaded only the first time sound is needed, so the app opens
 * quickly. Browsers only allow sound after the user clicks or presses a key,
 * which is always the case here.
 */
import type { Note } from '../song/model';
import { TICKS_PER_BEAT } from '../song/model';
import { pitchToFrequency } from '../music/theory';

type ToneModule = typeof import('tone');

let tonePromise: Promise<ToneModule> | null = null;
let synth: import('tone').PolySynth | null = null;
let stopTimer: ReturnType<typeof setTimeout> | null = null;

async function ready(): Promise<{ Tone: ToneModule; synth: import('tone').PolySynth }> {
  tonePromise ??= import('tone');
  const Tone = await tonePromise;
  await Tone.start();
  if (!synth) {
    synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.01, decay: 0.15, sustain: 0.5, release: 0.4 },
    }).toDestination();
    synth.volume.value = -8;
  }
  return { Tone, synth };
}

/** Plays one note briefly, for feedback while editing. */
export async function previewPitch(pitch: number, seconds = 0.35): Promise<void> {
  try {
    const { synth } = await ready();
    synth.triggerAttackRelease(pitchToFrequency(pitch), seconds);
  } catch {
    // Sound is a convenience; editing must keep working without it.
  }
}

/** Plays several notes together, such as a chord. */
export async function previewChord(pitches: number[], seconds = 0.8): Promise<void> {
  try {
    const { synth } = await ready();
    synth.triggerAttackRelease(pitches.map(pitchToFrequency), seconds);
  } catch {
    // Sound is optional.
  }
}

export function ticksToSeconds(ticks: number, tempo: number): number {
  return (ticks / TICKS_PER_BEAT) * (60 / tempo);
}

/**
 * Plays a list of notes from the start. Calls onEnd when finished.
 * Returns the total length in seconds.
 */
export async function playNotes(
  notes: (Note & { velocity?: number })[],
  tempo: number,
  lengthTicks: number,
  onEnd: () => void,
): Promise<number> {
  stopPlayback();
  const { Tone, synth } = await ready();
  const start = Tone.now() + 0.05;
  for (const n of notes) {
    synth.triggerAttackRelease(
      pitchToFrequency(n.pitch),
      Math.max(0.05, ticksToSeconds(n.dur, tempo) * 0.95),
      start + ticksToSeconds(n.tick, tempo),
      n.velocity ?? 0.8,
    );
  }
  const total = ticksToSeconds(lengthTicks, tempo);
  stopTimer = setTimeout(() => {
    stopTimer = null;
    onEnd();
  }, total * 1000 + 100);
  return total;
}

/** Stops playback and silences any sounding notes. */
export function stopPlayback(): void {
  if (stopTimer) {
    clearTimeout(stopTimer);
    stopTimer = null;
  }
  // Disposing the instrument also cancels notes scheduled for later;
  // a fresh one is made the next time sound is needed.
  synth?.dispose();
  synth = null;
}
