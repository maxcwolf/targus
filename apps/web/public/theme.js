// Puts the theme chosen in the user menu on <html> before the first paint, so a reload never
// flashes the other one. index.html loads it as a blocking script; it is a file of its own because
// a page with a content security policy cannot run an inline one. Without a choice (or without
// storage) the page follows the system. src/features/shell/theme.ts writes the choice.
/* global document, localStorage */
try {
  const theme = localStorage.getItem('targus-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  // Storage is blocked: follow the system.
}
