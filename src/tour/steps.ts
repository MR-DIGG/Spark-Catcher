/**
 * The first-visit tutorial: short text bubbles that point at each part of
 * the app in the order a song usually gets written: record, melody,
 * key, chords, lyrics, song shape.
 */

export interface TourStep {
  /** The data-tour name of the thing the bubble points at; none = a bubble in the middle. */
  target?: string;
  title: string;
  text: string;
  /**
   * Waits for the songwriter to do this instead of showing "Next": the step
   * moves on by itself once this data-tour name appears (for example, the
   * song screen after they click "New song").
   */
  waitFor?: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to Spark Catcher Studio',
    text: 'This studio helps you turn a song idea into a written song. This quick tour shows you around. It takes about a minute.',
  },
  {
    target: 'new-song',
    title: 'Start a song',
    text: 'Click “New song” to begin. Your songs save by themselves in this browser.',
    waitFor: 'workspaces',
  },
  {
    target: 'workspaces',
    title: 'Workspaces',
    text: 'These buttons switch the big area in the middle: Capture, Tune, Harmony, Words, Arrange and Sheet. Use them in any order you like.',
  },
  {
    target: 'record',
    title: 'Capture',
    text: 'Start here. Press Record and sing or hum your idea, or open a voice memo. No music theory needed, and no clicks to follow.',
  },
  {
    target: 'ws-melody',
    title: 'Tune',
    text: 'Your voice shows as a line with notes placed on it. Set the tempo so the bar lines match your singing, then fix notes with the tools on the left.',
  },
  {
    target: 'ws-chords',
    title: 'Harmony',
    text: 'Click a bar and pick a chord. The app guesses the key from your tune the first time you come here.',
  },
  {
    target: 'ws-lyrics',
    title: 'Words',
    text: 'Type your words one line per line. The app counts syllables, shows rhymes, and puts the words on your notes.',
  },
  {
    target: 'parts',
    title: 'Song parts',
    text: 'Your verses and choruses are listed here. Click one to work on it. The dots show if it has a tune, chords and words yet.',
  },
  {
    target: 'header',
    title: 'Split view and export',
    text: 'Split view shows two workspaces side by side, like the tune next to its words. Song settings hold the key and tempo. Export has the lead sheet and MIDI.',
  },
  {
    title: 'That’s it',
    text: 'Nothing you change here moves your notes by itself. See this tour again with the “Tutorial” button in the ⋯ menu.',
  },
];

/** Asks the app to show the tour (from any screen). */
export const OPEN_TOUR_EVENT = 'musicality:open-tour';

const SEEN_KEY = 'musicality.tourSeen';

export function tourSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Storage blocked: the tour shows again next visit, which is harmless.
  }
}
