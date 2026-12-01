import { describe, expect, it } from 'vitest';
import { markTourSeen, TOUR_STEPS, tourSeen } from './steps';

describe('tutorial', () => {
  it('points only at parts of the app that exist', () => {
    const files = import.meta.glob<string>(['../App.tsx', '../components/*.tsx'], { query: '?raw', import: 'default', eager: true });
    const source = Object.values(files).join('\n');
    for (const s of TOUR_STEPS) {
      for (const name of [s.target, s.waitFor].filter((n): n is string => Boolean(n))) {
        // The numbered step buttons are named from the list of steps.
        if (name.startsWith('step-')) {
          expect(source).toContain('data-tour={`step-${x.id}`}');
          expect(source).toContain(`id: '${name.slice(5)}'`);
        } else expect(source).toContain(`data-tour="${name}"`);
      }
    }
  });

  it('keeps each bubble short', () => {
    for (const s of TOUR_STEPS) expect(s.text.split(/\s+/).length).toBeLessThanOrEqual(40);
  });

  it('is shown once, then remembered', () => {
    localStorage.clear();
    expect(tourSeen()).toBe(false);
    markTourSeen();
    expect(tourSeen()).toBe(true);
  });
});
