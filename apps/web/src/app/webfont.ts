/**
 * Use the web font, whose stylesheet index.html only preloads. A stylesheet in the page's head holds
 * up the first paint until it has arrived, and a company network may never let that one through.
 */
export function applyWebFont(): void {
  for (const link of document.querySelectorAll('link[rel="preload"][as="style"]')) {
    link.setAttribute('rel', 'stylesheet');
  }
}
