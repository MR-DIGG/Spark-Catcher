/**
 * Measuring how well transcription works, the way music research does it
 * (the "note F-measure" of the MIREX note tracking task, as computed by the
 * mir_eval library: Raffel et al., "mir_eval", ISMIR 2014).
 *
 * A heard note counts as correct when it matches a note that was really sung:
 * it starts within 50 ms of it and is within half a semitone of its pitch.
 * Each real note can be matched only once.
 * - Precision: the share of heard notes that are correct.
 * - Recall: the share of real notes that were heard.
 * - F-measure: one score combining both (their harmonic mean), from 0 to 1.
 */

export interface TimedNote {
  /** Start, in seconds. */
  start: number;
  /** MIDI pitch. */
  pitch: number;
}

export interface NoteScore {
  precision: number;
  recall: number;
  f: number;
  matched: number;
}

export function noteFMeasure(
  reference: TimedNote[],
  estimate: TimedNote[],
  onsetTolerance = 0.05,
  pitchTolerance = 0.5,
): NoteScore {
  // Which real notes each heard note could match.
  const candidates = estimate.map((e) =>
    reference
      .map((r, i) => ({ i, ok: Math.abs(r.start - e.start) <= onsetTolerance && Math.abs(r.pitch - e.pitch) <= pitchTolerance }))
      .filter((c) => c.ok)
      .map((c) => c.i),
  );
  // Largest one-to-one matching (augmenting paths), as mir_eval does.
  const owner = new Array<number>(reference.length).fill(-1);
  const tryMatch = (e: number, seen: boolean[]): boolean => {
    for (const r of candidates[e]) {
      if (seen[r]) continue;
      seen[r] = true;
      if (owner[r] === -1 || tryMatch(owner[r], seen)) {
        owner[r] = e;
        return true;
      }
    }
    return false;
  };
  let matched = 0;
  for (let e = 0; e < estimate.length; e++) {
    if (tryMatch(e, new Array<boolean>(reference.length).fill(false))) matched++;
  }
  const precision = estimate.length ? matched / estimate.length : reference.length ? 0 : 1;
  const recall = reference.length ? matched / reference.length : 1;
  const f = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f, matched };
}
