/**
 * Pitch tracking: finds the note being sung or hummed in each short slice of
 * a recording.
 *
 * It uses the YIN method (de Cheveigné and Kawahara, "YIN, a fundamental
 * frequency estimator for speech and music", J. Acoust. Soc. Am. 111(4), 2002).
 * In plain terms: a sung note is a sound wave that repeats itself. For each
 * slice of audio, YIN tries every possible repeat length and measures how
 * well the wave matches a copy of itself shifted by that length. The shortest
 * length that matches well is one period of the note, and 1 / period is its
 * frequency. How well it matched tells us how sure we can be.
 */

export interface PitchFrame {
  /** Time of the middle of the slice, in seconds from the start. */
  time: number;
  /** Frequency in hertz, or null where nothing pitched was heard. */
  freq: number | null;
  /** How sure the tracker is, from 0 (guess) to 1 (clean, steady tone). */
  confidence: number;
  /** Loudness of the slice (root mean square of the samples). */
  rms: number;
}

export interface PitchOptions {
  /** Lowest frequency to look for, in hertz. Default 65 Hz (about C2). */
  minFreq?: number;
  /** Highest frequency to look for, in hertz. Default 1050 Hz (about C6). */
  maxFreq?: number;
  /** Time between slices, in seconds. Default 0.01 (10 ms). */
  hop?: number;
  /** YIN threshold: lower is stricter. The paper suggests 0.10 to 0.15. */
  threshold?: number;
  /** Slices quieter than this are treated as silence. */
  silence?: number;
}

/**
 * Tracks the pitch through a mono recording. Works at any sample rate, but is
 * fastest at a low one: 16 kHz is plenty for the human voice.
 */
export function trackPitch(samples: Float32Array, sampleRate: number, options: PitchOptions = {}): PitchFrame[] {
  const minFreq = options.minFreq ?? 65;
  const maxFreq = options.maxFreq ?? 1050;
  const hop = Math.max(1, Math.round((options.hop ?? 0.01) * sampleRate));
  const threshold = options.threshold ?? 0.12;
  const silence = options.silence ?? 0.01;

  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));
  const tauMax = Math.ceil(sampleRate / minFreq);
  // The compared window must be at least one period of the lowest note long.
  const window = tauMax;
  const frameLength = window + tauMax + 1;

  const diff = new Float64Array(tauMax + 2);
  const cmnd = new Float64Array(tauMax + 2);
  const frames: PitchFrame[] = [];

  for (let start = 0; start + frameLength <= samples.length; start += hop) {
    const time = (start + frameLength / 2) / sampleRate;

    let energy = 0;
    for (let i = start; i < start + frameLength; i++) energy += samples[i] * samples[i];
    const rms = Math.sqrt(energy / frameLength);
    if (rms < silence) {
      frames.push({ time, freq: null, confidence: 0, rms });
      continue;
    }

    // Step 2 of the paper: the difference function d(tau).
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      let sum = 0;
      for (let j = 0; j < window; j++) {
        const delta = samples[start + j] - samples[start + j + tau];
        sum += delta * delta;
      }
      diff[tau] = sum;
    }

    // Step 3: cumulative mean normalised difference d'(tau). It starts at 1
    // and dips towards 0 at each multiple of the period.
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      running += diff[tau];
      cmnd[tau] = running > 0 ? (diff[tau] * tau) / running : 1;
    }

    // Step 4: absolute threshold. Take the first dip below the threshold
    // (its lowest point), which avoids picking a period twice too long
    // ("octave errors"). If there is none, take the deepest dip overall.
    let best = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cmnd[tau] < threshold) {
        while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best === -1) {
      best = tauMin;
      for (let tau = tauMin + 1; tau <= tauMax; tau++) if (cmnd[tau] < cmnd[best]) best = tau;
    }

    // Step 5: parabolic interpolation between neighbouring lags, for a
    // period that falls between two samples.
    let period = best;
    const a = cmnd[best - 1];
    const b = cmnd[best];
    const c = cmnd[best + 1];
    const curve = a - 2 * b + c;
    if (curve > 0) period = best + (a - c) / (2 * curve);

    const confidence = Math.max(0, Math.min(1, 1 - b));
    // A dip that never got near zero means no clear pitch (breath, noise).
    const voiced = b < 0.35;
    frames.push({ time, freq: voiced ? sampleRate / period : null, confidence: voiced ? confidence : 0, rms });
  }
  return frames;
}

/** Converts a frequency to a MIDI pitch with a fractional part (69.0 = A4 = 440 Hz). */
export function frequencyToPitch(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}
