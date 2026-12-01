import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, loadTheme, nextTheme, saveTheme } from './theme';

beforeEach(() => localStorage.clear());

describe('colour theme', () => {
  it('is dark unless the user chose otherwise', () => {
    expect(loadTheme()).toBe('dark');
    saveTheme('light');
    expect(loadTheme()).toBe('light');
  });

  it('cycles dark, light, match computer', () => {
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme('light')).toBe('system');
    expect(nextTheme('system')).toBe('dark');
  });

  it('sets or clears the page theme', () => {
    const root = document.createElement('html');
    applyTheme('dark', root);
    expect(root.getAttribute('data-theme')).toBe('dark');
    applyTheme('system', root);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });
});
