/**
 * Colour theme: dark by default, with light and "match my computer" options.
 * The choice is remembered in this browser.
 */
export type ThemeChoice = 'dark' | 'light' | 'system';

const STORAGE_KEY = 'musicality.theme';
export const THEME_ORDER: ThemeChoice[] = ['dark', 'light', 'system'];

export function loadTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // Storage can be blocked; fall back to the default.
  }
  return 'dark';
}

export function saveTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Not remembered, but still applied for this visit.
  }
}

/** Sets the page's theme. "system" removes the setting so the computer's preference applies. */
export function applyTheme(choice: ThemeChoice, root: HTMLElement = document.documentElement): void {
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
}

export function nextTheme(choice: ThemeChoice): ThemeChoice {
  return THEME_ORDER[(THEME_ORDER.indexOf(choice) + 1) % THEME_ORDER.length];
}
