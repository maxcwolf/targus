import type { Page } from '@playwright/test';

/**
 * What the page's Content-Security-Policy blocks from here on, as the browser words it. The list
 * grows while the page is used; a page that works leaves it empty.
 */
export function blockedByCsp(page: Page): readonly string[] {
  const blocked: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) blocked.push(message.text());
  });
  return blocked;
}
