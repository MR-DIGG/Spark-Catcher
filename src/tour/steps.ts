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
    title: 'Welcome to Spark Catcher',
    text: 'This app helps you turn a song idea into a written song, one step at a time. This quick tour shows you around. It takes about a minute.',
  },
  {
    target: 'new-song',
    title: 'Start a song',
    text: 'Click “New song” to begin. Your songs save by themselves in this browser.',
    waitFor: 'steps',
  },
  {
    target: 'record',
    title: '1. Get your idea in',
    text: 'Start here. Press Record and sing or hum your idea, or open a voice memo. No music theory needed, and no clicks to follow.',
  },
  {
    target: 'step-melody',
    title: '2. Identify tune',
    text: 'Your voice shows as a line with notes placed on it. Set the tempo so the bar lines match your singing, play voice and notes together, and fix notes with the tools on the left.',
  },
  {
    target: 'step-details',
    title: '3. Key and details',
    text: 'Only now does the key come in: the app guesses it from your tune. Change it if you like, and pick a genre.',
  },
  {
    target: 'step-chords',
    title: '4. Chords',
    text: 'Click a bar and pick a chord, or press “Suggest chords for this melody” for ideas that fit your tune.',
  },
  {
    target: 'step-lyrics',
    title: '5. Lyrics',
    text: 'Type your words one line per line. The app counts syllables, shows rhymes, and puts the words on your notes.',
  },
  {
    target: 'step-song',
    title: '6. Song shape',
    text: 'Add verses and choruses, pick a song order like Verse, Chorus, Verse, Chorus, and play the whole song with a simple band.',
  },
  {
    target: 'header',
    title: 'Take it with you',
    text: 'Undo any change here. The Export menu has the lead sheet to print, MIDI for other music apps, and a backup of your song.',
  },
  {
    title: 'That’s it',
    text: 'You can jump between steps any time using the numbered buttons. See this tour again with the “Tutorial” button.',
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
