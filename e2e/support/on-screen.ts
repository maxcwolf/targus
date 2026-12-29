import { expect, type Page } from '@playwright/test';

// Checks of the review pages that only a real browser can make: what is drawn, and where.

/** On a small phone the menu that says how the diff is drawn is all on the screen, wherever its button is. */
async function expectDiffMenuOnScreen(page: Page): Promise<void> {
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 740 });
  const menu = page.getByRole('menu', { name: 'Diff options' });
  const expectOnScreen = async (): Promise<void> => {
    await page.getByRole('button', { name: 'Diff options' }).click();
    const box = await menu.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect(box && box.x + box.width).toBeLessThanOrEqual(360);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  };
  await expectOnScreen();
  // The number of the change pushes the button to the left.
  await page.getByRole('button', { name: 'Go to change' }).click();
  await expectOnScreen();
  await page.keyboard.press('0');
  if (wide) await page.setViewportSize(wide);
}

/**
 * What only a real browser can show: the change is found in the pixels of the diff image, and the menu of
 * the diff is on the screen of a phone.
 */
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
  await expectDiffMenuOnScreen(page);
}

/**
 * The page is no wider than the window. The window is what is left of it beside the scrollbar, for
 * which the page keeps room where the browser draws one, as on Linux.
 */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement;
        return scrollWidth - clientWidth;
      }),
    )
    .toBeLessThanOrEqual(0);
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
