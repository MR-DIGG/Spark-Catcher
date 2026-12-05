/**
 * Feedback from testers: a few questions turned into a short plain-text
 * report they can copy into a message or save as a file and send back.
 * Nothing is sent anywhere by the app itself.
 */

export interface FeedbackAnswers {
  /** 1 (very hard) to 5 (very easy), or 0 if not answered. */
  ease: number;
  tried: string;
  hard: string;
  liked: string;
  wish: string;
  /** Did they finish a song draft? */
  finished: 'yes' | 'partly' | 'no' | '';
}

export const EMPTY_ANSWERS: FeedbackAnswers = { ease: 0, tried: '', hard: '', liked: '', wish: '', finished: '' };

export const EASE_LABELS = ['', 'Very hard', 'Hard', 'OK', 'Easy', 'Very easy'];

export interface FeedbackContext {
  date: Date;
  browser: string;
  /** Short facts about the open song, if any, such as "3 sections, 24 bars". */
  song?: string;
}

export function feedbackReport(a: FeedbackAnswers, c: FeedbackContext): string {
  const line = (q: string, ans: string) => `${q}\n${ans.trim() || '(no answer)'}\n`;
  return [
    'Spark Catcher Studio feedback',
    `Date: ${c.date.toISOString().slice(0, 10)}`,
    `Browser: ${c.browser}`,
    c.song ? `Song: ${c.song}` : '',
    '',
    `How easy was it to use? ${a.ease ? `${a.ease} of 5 (${EASE_LABELS[a.ease]})` : '(no answer)'}`,
    `Did you finish a song draft? ${a.finished || '(no answer)'}`,
    '',
    line('What did you try to do?', a.tried),
    line('Where did you get stuck, or what was confusing?', a.hard),
    line('What did you like?', a.liked),
    line('What do you wish it could do?', a.wish),
  ]
    .filter((l, i, all) => l !== '' || all[i - 1] !== '')
    .join('\n')
    .trimEnd()
    .concat('\n');
}

/** A short browser description, such as "Chrome 131 on Windows". */
export function describeBrowser(ua: string): string {
  const browser =
    /Edg\/(\d+)/.exec(ua)?.[1] !== undefined
      ? `Edge ${/Edg\/(\d+)/.exec(ua)![1]}`
      : /Firefox\/(\d+)/.test(ua)
        ? `Firefox ${/Firefox\/(\d+)/.exec(ua)![1]}`
        : /Chrome\/(\d+)/.test(ua)
          ? `Chrome ${/Chrome\/(\d+)/.exec(ua)![1]}`
          : /Version\/(\d+).*Safari/.test(ua)
            ? `Safari ${/Version\/(\d+)/.exec(ua)![1]}`
            : 'Unknown browser';
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'unknown system';
  return `${browser} on ${os}`;
}
