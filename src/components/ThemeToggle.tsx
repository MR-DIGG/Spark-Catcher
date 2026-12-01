import { useEffect, useState } from 'react';
import { applyTheme, loadTheme, nextTheme, saveTheme, type ThemeChoice } from '../theme';

const LABELS: Record<ThemeChoice, string> = {
  dark: '☾ Dark',
  light: '☀ Light',
  system: '◐ Match computer',
};

/** Switches between dark, light and the computer's own setting. */
export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>(loadTheme);
  useEffect(() => {
    applyTheme(choice);
    saveTheme(choice);
  }, [choice]);
  return (
    <button
      className="quiet theme-toggle"
      title="Change colour theme"
      aria-label={`Colour theme: ${LABELS[choice]}. Click to change.`}
      onClick={() => setChoice(nextTheme(choice))}
    >
      {LABELS[choice]}
    </button>
  );
}
