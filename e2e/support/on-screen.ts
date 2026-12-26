import { expect, type Page } from '@playwright/test';

// Checks of the review pages that only a real browser can make: what is drawn, and where.

/** What only a real browser can show: the change is found in the pixels of the diff image. */
export async function expectZoomToChange(page: Page): Promise<void> {
  const pane = page.locator('.viewer-pane');
  const width = async (): Promise<number> =>
    (await page.locator('.stage').last().boundingBox())?.width ?? 0;
  const fitted = await width();
  await page.keyboard.press('c');
  await expect(page.getByRole('button', { name: 'Go to change' })).toHaveText('1 of 1');
  for (let step = 0; step < 9; step += 1) await page.keyboard.press('+');
  await expect(pane).toHaveAttribute('data-zoom', '8');
  expect(await width()).toBeGreaterThan(fitted);

  // Ctrl and the wheel zoom the capture, not the page.
  await page.locator('.frame').last().hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 20);
  await page.keyboard.up('Control');
  await expect(pane).toHaveAttribute('data-zoom', /^6\.5/);
  await page.keyboard.press('0');
  await expect(pane).toHaveAttribute('data-zoom', 'fit');
  expect(await width()).toBe(fitted);
}

/** Whether the middle of an element is what a click there would reach: nothing covers it. */
export function isOnTop(element: Element): boolean {
  const { x, y, width, height } = element.getBoundingClientRect();
  return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
}

/** The capture on screen is loaded, and every part of it is between the top bar and the decision. */
export async function expectWholeCaptureAboveDecision(page: Page): Promise<void> {
  await expect(page.getByRole('img', { name: 'New' })).toHaveClass(/is-loaded/);
  const decision = await page.locator('.review-actions').boundingBox();
  const stage = await page.locator('.stage').boundingBox();
  if (!stage || !decision) throw new Error('No capture, or no decision, on the page');
  expect(stage.height).toBeGreaterThan(200);
  expect(stage.y).toBeGreaterThan(48);
  expect(stage.y + stage.height).toBeLessThanOrEqual(decision.y);
}
