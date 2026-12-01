import { describe, expect, it } from 'vitest';
import { describeBrowser, EMPTY_ANSWERS, feedbackReport } from './report';

describe('tester feedback', () => {
  it('writes the answers as a short report', () => {
    const text = feedbackReport(
      { ...EMPTY_ANSWERS, ease: 4, finished: 'partly', tried: 'Hum a chorus', hard: 'Finding the lyrics box' },
      { date: new Date('2026-12-01T10:00:00Z'), browser: 'Chrome 131 on Mac', song: '3 sections, 24 bars' },
    );
    expect(text).toContain('Date: 2026-12-01');
    expect(text).toContain('Song: 3 sections, 24 bars');
    expect(text).toContain('4 of 5 (Easy)');
    expect(text).toContain('finish a song draft? partly');
    expect(text).toContain('What did you try to do?\nHum a chorus');
    expect(text).toContain('What did you like?\n(no answer)');
    expect(text).not.toMatch(/\n\n\n/);
  });

  it('names common browsers', () => {
    expect(
      describeBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'),
    ).toBe('Safari 18 on Mac');
    expect(describeBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe(
      'Chrome 131 on Windows',
    );
    expect(
      describeBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0'),
    ).toBe('Edge 131 on Windows');
    expect(describeBrowser('Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0')).toBe('Firefox 133 on Android');
  });
});
