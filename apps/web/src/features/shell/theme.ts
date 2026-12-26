import { useState } from 'react';

/** `system` follows `prefers-color-scheme`, and is what a browser that was never asked has. */
export type Theme = 'light' | 'dark' | 'system';

/** Also in public/theme.js, which reads it before the first paint. */
const storageKey = 'targus-theme';

/** The theme on the page now: the one public/theme.js found in storage, or chosen since. */
function currentTheme(): Theme {
  const theme = document.documentElement.dataset.theme;
  return theme === 'light' || theme === 'dark' ? theme : 'system';
}

function remember(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, theme);
  } catch {
    // Storage is blocked: the choice holds until the page is reloaded.
  }
}

/** The chosen theme and its setter. The colours follow `data-theme` in styles/tokens.css. */
export function useTheme(): readonly [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState(currentTheme);
  const choose = (next: Theme): void => {
    if (next === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    remember(next);
    setTheme(next);
  };
  return [theme, choose];
}
