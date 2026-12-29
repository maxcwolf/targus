import { expect, it } from 'vitest';

import { FakeBrowser } from './browser-page.fake.ts';
import { WebStorybook } from './web-storybook.adapter.ts';

it.each([
  [420, { reason: 'inner', hidden: 320 }],
  [101, null],
  [undefined, null],
])('reports what a list with content %s high does not show', async (listHeight, clipped) => {
  const story = { event: 'storyRendered', payload: 'a--one' };
  const browser = new FakeBrowser({
    'a--one': listHeight === undefined ? story : { ...story, listHeight },
  });
  const storybook = new WebStorybook(browser, {
    baseUrl: 'http://127.0.0.1:6006',
    viewport: { width: 1200, height: 900 },
    pixelRatio: 1,
  });
  await storybook.selectStory('a--one', 1000);
  await storybook.screenshot();

  await expect(storybook.clipped()).resolves.toEqual(clipped);
});
