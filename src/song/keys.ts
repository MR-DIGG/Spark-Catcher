/** The keys offered in the key picker, in circle-of-fifths order. */
const MAJOR = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
const MINOR = ['A', 'E', 'B', 'F#', 'C#', 'G#', 'Eb', 'Bb', 'F', 'C', 'G', 'D'];

export const KEYS: string[] = [
  ...MAJOR.map((k) => `${k} major`),
  ...MINOR.map((k) => `${k} minor`),
];
