/**
 * The first-visit tutorial: short text bubbles that point at each part of
 * the app in the order a song usually gets written: record, beat,
 * melody, key, chords, lyrics, song shape.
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
    target: 'step-tempo',
    title: '2. Find the beat',
    text: 'Next, tap along while your recording plays, or let the app detect the beat. Getting the beat right makes the notes land in the right places.',
  },
  {
    target: 'step-melody',
    title: '3. Check the melody',
    text: 'Your tune shows as blocks over the line of what you sang. Play your voice, the notes, or both together, and drag the slider to move around. Drag blocks to fix them.',
  },
  {
    target: 'step-details',
    title: '4. Key and details',
    text: 'The app guesses your key from the tune, so you don’t need to know it. Change it here if you like, and pick a genre.',
  },
  {
    target: 'step-chords',
    title: '5. Chords',
    text: 'Click a bar and pick a chord, or press “Suggest chords for this melody” for ideas that fit your tune.',
  },
  {
    target: 'step-lyrics',
    title: '6. Lyrics',
    text: 'Type your words one line per line. The app counts syllables, shows rhymes, and puts the words on your notes.',
  },
  {
    target: 'step-song',
    title: '7. Song shape',
    text: 'Add verses and choruses, pick a song order like Verse, Chorus, Verse, Chorus, and play the whole song with a simple band.',
  },
  {
    target: 'header',
    title: 'Take it with you',
    text: 'Undo any change here. When you’re happy, view the lead sheet to print, or export MIDI for other music apps.',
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
