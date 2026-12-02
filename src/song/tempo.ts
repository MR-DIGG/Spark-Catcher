/**
 * Finding the beat of a recording, so its notes land in the right places.
 *
 * Notes are put on a grid of beats, so the grid has to match the singer:
 * the right tempo (how fast the beats go) and the right start (where bar 1
 * begins in the recording). With a wrong tempo the pitches still come out,
 * but every note lands in a musically wrong place, and notes past the end
 * of the section are lost. There are two ways to find the beat:
 *
 * - Tapping: the songwriter taps along while the recording plays.
 * - Detecting: the app looks at when the sung notes start and finds the
 *   steady beat that best explains them.
 */

export interface Beat {
  /** Beats per minute of the tapped or detected beat. */
  bpm: number;
  /** Time in the recording, in seconds, of the first beat (the start of bar 1). */
  firstBeat: number;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * The beat from taps (times in seconds of the recording). The first tap is
 * the start of bar 1. A missed tap (a gap of about two beats) is allowed.
 * Needs at least 4 taps.
 */
export function beatFromTaps(taps: number[]): Beat | null {
  const t = [...taps].sort((a, b) => a - b);
  if (t.length < 4) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]).filter((g) => g > 0.15);
  if (gaps.length < 3) return null;
  // The usual gap between taps; gaps much longer are missed taps, counted as several beats.
  const typical = median(gaps.filter((g) => g < 1.6 * median(gaps)));
  // Number each tap by its beat, then fit a straight line through (beat number, time):
  // the slope is the beat length, and it averages out small timing wobbles.
  const index = t.map((x) => Math.round((x - t[0]) / typical));
  const n = t.length;
  const mx = index.reduce((a, b) => a + b, 0) / n;
  const my = t.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (index[i] - mx) * (t[i] - my);
    den += (index[i] - mx) ** 2;
  }
  if (den === 0) return null;
  const beat = num / den;
  if (!(beat > 0)) return null;
  return { bpm: 60 / beat, firstBeat: my - beat * mx };
}

export interface Onset {
  /** Seconds into the recording where a note starts. */
  time: number;
  /** How much the note counts: longer, surer notes count more. */
  weight: number;
}

/**
 * Detects the beat from note starts. Every candidate tempo from `min` to
 * `max` beats per minute is scored by how well the note starts sit on its
 * beats, half-beats and quarter-beats (a phase-locking score, as in comb-filter tempo
 * estimation), with a gentle preference for everyday tempos around 100.
 * Bar 1 is put on the beat nearest the first note.
 */
export function detectBeat(onsets: Onset[], min = 60, max = 180): Beat | null {
  if (onsets.length < 4) return null;
  const first = Math.min(...onsets.map((o) => o.time));
  let best: { score: number; bpm: number; phase: number } | null = null;
  for (let bpm = min; bpm <= max; bpm += 0.25) {
    const period = 60 / bpm;
    let score = 0;
    let phase = 0;
    // Beats, half-beats and quarter-beats; weights tuned on the 30-melody test set.
    for (const [level, levelWeight] of [
      [1, 1],
      [2, 1],
      [4, 0.3],
    ]) {
      let x = 0;
      let y = 0;
      let total = 0;
      for (const o of onsets) {
        const angle = (2 * Math.PI * level * (o.time - first)) / period;
        x += o.weight * Math.cos(angle);
        y += o.weight * Math.sin(angle);
        total += o.weight;
      }
      const fit = Math.hypot(x, y) / total;
      score += levelWeight * fit;
      if (level === 1) phase = (Math.atan2(y, x) / (2 * Math.PI)) * period;
    }
    // Prefer tempos near 100 bpm a little (on a log scale), so a slow song is not read at double speed.
    score *= Math.exp(-0.5 * (Math.log2(bpm / 100) / 0.6) ** 2) * 0.6 + 0.4;
    if (!best || score > best.score) best = { score, bpm, phase };
  }
  if (!best) return null;
  const period = 60 / best.bpm;
  // Beats fall at first + phase + k * period; take the one nearest the first note.
  const firstBeat = first + best.phase - Math.round(best.phase / period) * period;
  return { bpm: Math.round(best.bpm * 10) / 10, firstBeat };
}

/** True when two tempos match within 4%, or are double or half of each other when `octave` is set. */
export function sameTempo(a: number, b: number, octave = false): boolean {
  const ratios = octave ? [1, 2, 0.5] : [1];
  return ratios.some((r) => Math.abs(a / (b * r) - 1) < 0.04);
}

/**
 * Moves bar 1 back by whole bars until the first sung note is inside the
 * song, so notes sung before the beat was found (a pickup, or notes before
 * the first tap) are kept instead of cut off. The beat stays the same.
 */
export function startBeforeFirstNote(startAt: number, firstNote: number | undefined, barSeconds: number, tolerance: number): number {
  if (firstNote === undefined || barSeconds <= 0 || firstNote >= startAt - tolerance) return startAt;
  return startAt - Math.ceil((startAt - tolerance - firstNote) / barSeconds) * barSeconds;
}
