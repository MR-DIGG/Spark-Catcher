/**
 * Splitting English lyrics into syllables, so each syllable can sit on one
 * melody note.
 *
 * English spelling does not show syllables reliably, so this uses common
 * rules of thumb (vowel groups, silent "e", consonant+"le", splitting
 * between consonants). It gets most words right. Where it is wrong, the
 * songwriter can type the split with hyphens ("ev-ery") and that is used as is.
 */

const VOWELS = 'aeiouy';
/** Letter pairs that make one sound and stay together. */
const DIGRAPHS = ['ch', 'sh', 'th', 'ph', 'wh', 'ck', 'ng', 'gh', 'qu'];

function isVowel(word: string, i: number): boolean {
  const c = word[i];
  if (!VOWELS.includes(c)) return false;
  // "y" at the start of a word is a consonant (yes, you).
  if (c === 'y' && i === 0) return false;
  return true;
}

/** Positions [start, end) of the vowel groups that each make a syllable. */
function vowelGroups(word: string): [number, number][] {
  const groups: [number, number][] = [];
  let i = 0;
  while (i < word.length) {
    if (isVowel(word, i)) {
      const start = i;
      while (i < word.length && isVowel(word, i)) i++;
      groups.push([start, i]);
    } else i++;
  }
  if (groups.length > 1) {
    const last = groups[groups.length - 1];
    const tail = word.slice(last[0]);
    const before = word[last[0] - 1];
    // Silent final "e" (make, time), but not consonant + "le" (little, table).
    const silentE = tail === 'e' && !(before === 'l' && last[0] >= 2 && !isVowel(word, last[0] - 2));
    // "-es" and "-ed" endings are usually silent too (makes, loved), except
    // after sounds that need the extra syllable (wishes, wanted).
    const silentEs = tail === 'es' && !/(s|x|z|ch|sh|ge|ce)es$/.test(word);
    const silentEd = tail === 'ed' && !/(t|d)ed$/.test(word);
    if (silentE || silentEs || silentEd) groups.pop();
  }
  return groups;
}

/** Number of syllables in one word. */
export function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (word.includes('-')) return word.split('-').filter((p) => /[a-z]/i.test(p)).length;
  return Math.max(1, vowelGroups(w).length);
}

/**
 * Splits one word into syllables. The pieces keep the original spelling and
 * punctuation; every piece but the last ends with "-" to show the word goes on.
 */
export function splitWord(word: string): string[] {
  if (word.includes('-')) {
    const parts = word.split('-').filter((p) => p.length > 0);
    return parts.map((p, i) => (i < parts.length - 1 ? `${p}-` : p));
  }
  const lower = word.toLowerCase();
  // Work on letters only, then map cut points back to the original word.
  const letters: number[] = [];
  for (let i = 0; i < lower.length; i++) if (/[a-z]/.test(lower[i])) letters.push(i);
  const w = letters.map((i) => lower[i]).join('');
  const groups = vowelGroups(w);
  if (groups.length <= 1) return [word];

  const cuts: number[] = []; // index in w where a new syllable starts
  for (let g = 0; g + 1 < groups.length; g++) {
    const from = groups[g][1];
    const to = groups[g + 1][0];
    const consonants = w.slice(from, to);
    let cut: number;
    if (consonants.length === 0) cut = to;
    else if (consonants.length === 1) cut = from; // V-CV: ti-ger
    else if (g + 1 === groups.length - 1 && w.endsWith('le') && to === w.length - 1) cut = to - 2; // lit-tle, ta-ble
    else {
      // VC-CV (win-ter), but keep letter pairs like "th" and "ck" together.
      cut = from + 1;
      const pair = consonants.slice(0, 2);
      if (DIGRAPHS.includes(pair)) cut = from + (consonants.length > 2 ? 2 : pair === 'ck' || pair === 'ng' ? 2 : 0);
    }
    cuts.push(cut);
  }

  const pieces: string[] = [];
  let start = 0;
  for (const cut of cuts) {
    const at = letters[cut];
    if (at === undefined || at <= start) continue;
    pieces.push(word.slice(start, at) + '-');
    start = at;
  }
  pieces.push(word.slice(start));
  return pieces;
}

/** All the syllables of a line or text, in order. */
export function splitLyrics(text: string): string[] {
  return text
    .split(/\s+/)
    .filter((w) => /[a-z0-9]/i.test(w))
    .flatMap(splitWord);
}

/** Syllables in a line of lyrics. */
export function lineSyllables(line: string): number {
  return line
    .split(/\s+/)
    .filter((w) => /[a-z]/i.test(w))
    .reduce((n, w) => n + countSyllables(w), 0);
}
