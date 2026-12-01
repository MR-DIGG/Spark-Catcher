/**
 * Synthetic sung melodies for testing transcription. They imitate the things
 * that make real singing hard to transcribe: a voice with many overtones and
 * vowel formants, vibrato, scooping up into notes, drifting pitch, singing
 * out of tune overall, smooth (legato) note changes, consonants and breath
 * noise. Only used by tests and the accuracy benchmark.
 */
import type { TimedNote } from '../song/evaluate';

export const VOICE_RATE = 16000;

export interface SungNote {
  pitch: number;
  /** Length in seconds, including any gap after it. */
  seconds: number;
  /** Joined smoothly to the next note, with no gap. */
  legato?: boolean;
}

export interface VoiceStyle {
  /** Overall tuning error in semitones (-0.3 is 30 cents flat). */
  detune: number;
  /** Vibrato depth in semitones (0.3 is ±30 cents). */
  vibrato: number;
  /** How far below each note the voice starts, in semitones, sliding up over 80 ms. */
  scoop: number;
  /** Background noise level. */
  noise: number;
  /** Vowel formants in hertz ("ah": 730, 1090, 2440). */
  formants: [number, number, number];
  /** A short "d" consonant noise at each separate note's start. */
  consonants: boolean;
}

export const PLAIN_VOICE: VoiceStyle = {
  detune: 0,
  vibrato: 0,
  scoop: 0,
  noise: 0.002,
  formants: [730, 1090, 2440],
  consonants: false,
};

/** Seeded random numbers, so every test run hears the same recordings. */
export function random(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function resonance(freq: number, centre: number, bandwidth = 120): number {
  const x = (freq - centre) / bandwidth;
  return 1 / (1 + x * x);
}

/** Renders a melody. Returns the audio and the real note starts, for scoring. */
export function singMelody(
  notes: SungNote[],
  style: VoiceStyle,
  seed = 1,
  leadIn = 0.3,
): { samples: Float32Array; reference: TimedNote[] } {
  const rand = random(seed);
  const total = leadIn + notes.reduce((s, n) => s + n.seconds, 0) + 0.4;
  const out = new Float32Array(Math.ceil(total * VOICE_RATE));
  const reference: TimedNote[] = [];
  let phase = 0;
  let drift = 0;
  let t0 = leadIn;
  let prevPitch: number | null = null;

  for (let k = 0; k < notes.length; k++) {
    const note = notes[k];
    const joinedFromPrev = k > 0 && notes[k - 1].legato;
    const sounding = note.legato ? note.seconds : note.seconds * (0.8 + 0.1 * rand());
    reference.push({ start: t0, pitch: note.pitch });
    const n0 = Math.round(t0 * VOICE_RATE);
    const n = Math.round(sounding * VOICE_RATE);
    const vibratoRate = 5 + rand();
    for (let i = 0; i < n && n0 + i < out.length; i++) {
      const t = i / VOICE_RATE;
      // Pitch: target, plus a glide from the previous note (legato) or a scoop from below.
      let p = note.pitch + style.detune;
      if (joinedFromPrev && prevPitch !== null && t < 0.06) p += (prevPitch - note.pitch) * (1 - t / 0.06);
      else if (!joinedFromPrev && t < 0.08) p -= style.scoop * (1 - t / 0.08);
      if (t > 0.15) p += style.vibrato * Math.min(1, (t - 0.15) / 0.2) * Math.sin(2 * Math.PI * vibratoRate * t);
      drift += (rand() - 0.5) * 0.002;
      drift *= 0.999;
      p += drift;
      const freq = 440 * 2 ** ((p - 69) / 12);
      phase += (2 * Math.PI * freq) / VOICE_RATE;
      // Voice: harmonics falling off like a real voice source, shaped by the vowel.
      let v = 0;
      for (let h = 1; h <= 12 && h * freq < VOICE_RATE / 2; h++) {
        const gain =
          (1 / h) *
          (0.3 + resonance(h * freq, style.formants[0]) + 0.6 * resonance(h * freq, style.formants[1]) + 0.3 * resonance(h * freq, style.formants[2]));
        v += gain * Math.sin(h * phase);
      }
      const attack = joinedFromPrev ? 1 : Math.min(1, t / 0.03);
      const release = note.legato ? 1 : Math.min(1, (sounding - t) / 0.06);
      out[n0 + i] += 0.15 * v * attack * release;
    }
    if (style.consonants && !joinedFromPrev) {
      for (let i = 0; i < 0.015 * VOICE_RATE && n0 + i < out.length; i++) out[n0 + i] += 0.08 * (rand() - 0.5);
    }
    prevPitch = note.pitch;
    t0 += note.seconds;
  }
  for (let i = 0; i < out.length; i++) out[i] += style.noise * (rand() - 0.5) * 2;
  return { samples: out, reference };
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/** A random singable pop/folk-style melody: mostly steps, some leaps, in a major key. */
export function randomMelody(seed: number): { notes: SungNote[]; style: VoiceStyle; tempo: number } {
  const rand = random(seed * 7919);
  const low = rand() < 0.5;
  const tonic = (low ? 48 : 57) + Math.floor(rand() * 5);
  const tempo = 80 + Math.floor(rand() * 60);
  const beat = 60 / tempo;
  const lengths = [0.5, 1, 1, 1, 1.5, 2];
  const count = 8 + Math.floor(rand() * 8);
  let degree = Math.floor(rand() * 5);
  const notes: SungNote[] = [];
  for (let i = 0; i < count; i++) {
    const r = rand();
    degree += r < 0.6 ? (rand() < 0.5 ? -1 : 1) : r < 0.85 ? (rand() < 0.5 ? -2 : 2) : r < 0.92 ? 0 : rand() < 0.5 ? -4 : 4;
    degree = Math.max(-3, Math.min(9, degree));
    const octave = Math.floor(degree / 7);
    const pitch = tonic + 12 * octave + MAJOR[((degree % 7) + 7) % 7];
    notes.push({ pitch, seconds: lengths[Math.floor(rand() * lengths.length)] * beat, legato: rand() < 0.35 });
  }
  notes[notes.length - 1].legato = false;
  // The same pitch twice, joined smoothly, is really one long note.
  for (let i = 0; i + 1 < notes.length; i++) if (notes[i].pitch === notes[i + 1].pitch) notes[i].legato = false;
  const vowels: [number, number, number][] = [
    [730, 1090, 2440], // ah
    [530, 1840, 2480], // eh
    [300, 870, 2240], // oo
    [570, 840, 2410], // aw
  ];
  const style: VoiceStyle = {
    detune: (rand() - 0.5) * 0.8,
    vibrato: rand() < 0.5 ? 0 : 0.15 + rand() * 0.3,
    scoop: rand() < 0.5 ? 0 : 0.5 + rand() * 0.8,
    noise: 0.002 + rand() * 0.01,
    formants: vowels[Math.floor(rand() * vowels.length)],
    consonants: rand() < 0.5,
  };
  return { notes, style, tempo };
}
