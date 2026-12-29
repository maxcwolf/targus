import { expect, type Page } from '@playwright/test';

import { expectNoSidewaysScroll } from './on-screen.ts';

/** The first main build is what the library shows: its three stories, images included. */
export async function expectLibraryOfThreeStories(page: Page): Promise<void> {
  const rail = page.getByRole('navigation', { name: 'App' });
  await rail.getByRole('link', { name: 'Library' }).click();
  await expect(page.locator('.story-card')).toHaveCount(3);
  await page.getByRole('link', { name: 'Fixture/Solid : Red' }).click();
  const capture = page.getByRole('img', { name: 'Fixture/Solid : Red' });
  await expect
    .poll(() => capture.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  // On a phone the story fits, and the tree is a drawer, open on the story.
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(capture).toBeInViewport();
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: 'Stories' }).click();
  const drawer = page.getByRole('dialog', { name: 'Stories' });
  await expect(drawer.getByRole('link', { name: 'Red' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  // Where the story is further down than the window, the way out and the search stay over it.
  await page.setViewportSize({ width: 390, height: 300 });
  await page.getByRole('button', { name: 'Stories' }).click();
  await expect(drawer.getByRole('link', { name: 'Red' })).toBeInViewport({ ratio: 1 });
  await expect(drawer.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  await expect(drawer.getByRole('searchbox')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  if (wide) await page.setViewportSize(wide);
}

/** The pull request's branch as it was captured, and a link to its build that opens the same. */
export async function expectLibraryOfBranch(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'App' })
    .getByRole('link', { name: 'Library' })
    .click();
  await page.getByRole('combobox', { name: 'Branch' }).selectOption('feature/e2e');
  await expect(page.getByText('As captured')).toBeVisible();
  await page.getByRole('link', { name: 'Fixture/Solid : Red, Changed' }).click();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy permalink' }).click();
  await expect(page.getByText('Copied')).toBeVisible();

  await page.goto(await page.evaluate(() => navigator.clipboard.readText()));
  await expect(page).toHaveURL(/build=/);
  await expect(page.getByRole('combobox', { name: 'Branch' })).toHaveValue('feature/e2e');
  await expect(page.getByRole('link', { name: /^Open in build/ })).toBeVisible();
}
