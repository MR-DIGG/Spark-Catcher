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

let nativeContext: AudioContext | null = null;

async function ready(): Promise<{ Tone: ToneModule; synth: import('tone').PolySynth }> {
  if (!tonePromise) {
    tonePromise = import('tone').then((Tone) => {
      // Tone.js normally wraps the browser's audio system in its own layer,
      // which cannot record from the microphone. Giving it the browser's own
      // audio context lets playback and recording share one clock, so the
      // count-in clicks and the recording line up exactly.
      nativeContext = new AudioContext({ latencyHint: 'interactive' });
      Tone.setContext(nativeContext);
      return Tone;
    });
  }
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
 * Returns the total length in seconds. `at` is an audio context time to
 * start at, to line the notes up with a recording started at the same time.
 */
export async function playNotes(
  notes: (Note & { velocity?: number })[],
  tempo: number,
  lengthTicks: number,
  onEnd: () => void,
  at?: number,
): Promise<number> {
  stopPlayback();
  const { Tone, synth } = await ready();
  const start = at ?? Tone.now() + 0.05;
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

interface Band {
  piano: import('tone').PolySynth;
  bass: import('tone').MonoSynth;
  pad: import('tone').PolySynth;
  kick: import('tone').MembraneSynth;
  snare: import('tone').NoiseSynth;
  hat: import('tone').MetalSynth;
  all: { dispose(): unknown }[];
}
let band: Band | null = null;

function makeBand(Tone: ToneModule): Band {
  const piano = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.005, decay: 0.3, sustain: 0.25, release: 0.6 },
  }).toDestination();
  piano.volume.value = -14;
  const bass = new Tone.MonoSynth({
    oscillator: { type: 'square' },
    filter: { Q: 1, type: 'lowpass', rolloff: -24 },
    envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.2 },
    filterEnvelope: { attack: 0.01, decay: 0.15, sustain: 0.3, release: 0.2, baseFrequency: 120, octaves: 2.5 },
  }).toDestination();
  bass.volume.value = -10;
  const pad = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', count: 3, spread: 20 },
    envelope: { attack: 0.6, decay: 0.5, sustain: 0.8, release: 1.2 },
  });
  const padFilter = new Tone.Filter(1200, 'lowpass').toDestination();
  pad.connect(padFilter);
  pad.volume.value = -26;
  const kick = new Tone.MembraneSynth({ pitchDecay: 0.03, octaves: 6 }).toDestination();
  kick.volume.value = -6;
  const snare = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.15, sustain: 0 } }).toDestination();
  snare.volume.value = -16;
  const hat = new Tone.MetalSynth({ envelope: { attack: 0.001, decay: 0.05, release: 0.01 }, harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5 }).toDestination();
  hat.frequency.value = 250;
  hat.volume.value = -30;
  return { piano, bass, pad, kick, snare, hat, all: [piano, bass, pad, padFilter, kick, snare, hat] };
}

/** Notes for each part of the band, as made by arrangeSong. */
export type BandParts = Partial<Record<'melody' | 'piano' | 'bass' | 'drums' | 'pad', (Note & { velocity?: number })[]>>;

/**
 * Plays the melody with a backing band (piano, bass, drums, pad) from `fromTick`.
 * Calls onEnd when finished.
 */
export async function playBand(parts: BandParts, tempo: number, lengthTicks: number, onEnd: () => void, fromTick = 0): Promise<void> {
  stopPlayback();
  const { Tone, synth } = await ready();
  band = makeBand(Tone);
  const b = band;
  const start = Tone.now() + 0.1;
  const when = (tick: number) => start + ticksToSeconds(tick - fromTick, tempo);
  const len = (dur: number) => Math.max(0.05, ticksToSeconds(dur, tempo));
  const live = (n: Note) => n.tick >= fromTick && n.tick < lengthTicks;
  for (const n of (parts.melody ?? []).filter(live)) {
    synth.triggerAttackRelease(pitchToFrequency(n.pitch), len(n.dur) * 0.95, when(n.tick), n.velocity ?? 0.8);
  }
  for (const n of (parts.piano ?? []).filter(live)) b.piano.triggerAttackRelease(pitchToFrequency(n.pitch), len(n.dur), when(n.tick), n.velocity ?? 0.5);
  for (const n of (parts.pad ?? []).filter(live)) b.pad.triggerAttackRelease(pitchToFrequency(n.pitch), len(n.dur), when(n.tick), n.velocity ?? 0.3);
  // One bass note at a time: a later note cuts the one before.
  for (const n of (parts.bass ?? []).filter(live)) b.bass.triggerAttackRelease(pitchToFrequency(n.pitch), len(n.dur), when(n.tick), n.velocity ?? 0.7);
  // Mono drum voices need strictly later start times than the hit before.
  const lastAt = new Map<number, number>();
  for (const n of [...(parts.drums ?? [])].filter(live).sort((x, y) => x.tick - y.tick)) {
    const voice = n.pitch === 36 ? 'kick' : n.pitch === 38 || n.pitch === 37 ? 'snare' : n.pitch === 49 ? 'crash' : 'hat';
    const key = voice === 'hat' ? 3 : voice === 'kick' ? 0 : 1; // the crash uses the snare's noise voice
    let t = when(n.tick);
    const prev = lastAt.get(key);
    if (prev !== undefined && t <= prev) t = prev + 0.001;
    lastAt.set(key, t);
    const v = n.velocity ?? 0.7;
    if (voice === 'kick') b.kick.triggerAttackRelease('C1', 0.2, t, v);
    else if (voice === 'snare') b.snare.triggerAttackRelease(n.pitch === 37 ? 0.03 : 0.12, t, v);
    else if (voice === 'crash') b.snare.triggerAttackRelease(0.6, t, v * 0.5);
    else b.hat.triggerAttackRelease(n.pitch === 46 ? 0.2 : 0.04, t, v);
  }
  const total = ticksToSeconds(lengthTicks - fromTick, tempo);
  stopTimer = setTimeout(() => {
    stopTimer = null;
    onEnd();
  }, total * 1000 + 300);
}

let clickSynth: import('tone').MembraneSynth | null = null;

/** The browser audio context that all sound goes through, started and ready. */
export async function audioContext(): Promise<AudioContext> {
  await ready();
  return nativeContext!;
}

/**
 * Plays a click on every beat for `bars` bars, louder on the first beat of
 * each bar. Returns how many seconds from now the first click sounds, and
 * the audio context time when it sounds.
 */
export async function playClicks(
  bars: number,
  beatsPerBar: number,
  tempo: number,
): Promise<{ lead: number; at: number }> {
  const { Tone } = await ready();
  clickSynth ??= new Tone.MembraneSynth({ octaves: 2, pitchDecay: 0.01 }).toDestination();
  const lead = 0.1;
  const start = Tone.now() + lead;
  const beat = 60 / tempo;
  for (let i = 0; i < bars * beatsPerBar; i++) {
    const accent = i % beatsPerBar === 0;
    clickSynth.triggerAttackRelease(accent ? 'C6' : 'G5', 0.03, start + i * beat, accent ? 0.9 : 0.5);
  }
  return { lead, at: start };
}

/**
 * Plays a click at each of the given audio context times; accented clicks
 * (the first beat of a bar) are higher and louder.
 */
export async function playClicksAt(times: { at: number; accent: boolean }[]): Promise<void> {
  const { Tone } = await ready();
  clickSynth ??= new Tone.MembraneSynth({ octaves: 2, pitchDecay: 0.01 }).toDestination();
  for (const t of times) clickSynth.triggerAttackRelease(t.accent ? 'C6' : 'G5', 0.03, t.at, t.accent ? 0.9 : 0.5);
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
  clickSynth?.dispose();
  clickSynth = null;
  band?.all.forEach((x) => x.dispose());
  band = null;
}
