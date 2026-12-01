/**
 * The first-visit tutorial: short text bubbles that point at each part of
 * the app in the order a song usually gets written.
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
    title: 'Welcome to Musicality',
    text: 'This app helps you turn a song idea into a written song. This quick tour shows you around. It takes about a minute.',
  },
  {
    target: 'new-song',
    title: 'Start a song',
    text: 'Click “New song” to begin. Your songs save by themselves in this browser.',
    waitFor: 'melody',
  },
  {
    target: 'details',
    title: 'Song details',
    text: 'Name your song and set how fast it goes. If you don’t know the key, leave it: the app can guess it from your tune later.',
  },
  {
    target: 'sing',
    title: 'Get your tune in',
    text: 'Press “Sing it” and hum or sing your idea. The app turns it into notes. You can also open a recording or click notes in by hand.',
  },
  {
    target: 'melody',
    title: 'Fix the notes',
    text: 'Your tune shows here as blocks. Drag a block to move it. Pink blocks are notes the app wasn’t sure about, so give those a listen.',
  },
  {
    target: 'chords',
    title: 'Add chords',
    text: 'Click a bar, then pick a chord for it. Once the song has a key, press “Suggest chords for this melody” for ideas that fit your tune.',
  },
  {
    target: 'lyrics',
    title: 'Write the words',
    text: 'Type your lyrics one line per line. The app counts syllables, shows which lines rhyme, and puts the words on your notes.',
  },
  {
    target: 'sections',
    title: 'Verses, choruses and more',
    text: 'A song has parts. Click a part to work on it. “Suggest ideas” fills an empty part using your own tune. Tick Lock to keep a part as it is.',
  },
  {
    target: 'form',
    title: 'Song order',
    text: 'Choose a shape like Verse, Chorus, Verse, Chorus and press “Use this form”. Then press “Play song” to hear it all with a simple band.',
  },
  {
    target: 'header',
    title: 'Take it with you',
    text: 'Undo any change here. When you’re happy, view the lead sheet to print, or export MIDI for other music apps.',
  },
  {
    title: 'That’s it',
    text: 'Have fun writing. You can see this tour again any time with the “Tutorial” button.',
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
