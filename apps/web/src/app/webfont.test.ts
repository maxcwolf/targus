import { afterEach, expect, it } from 'vitest';

import { applyWebFont } from './webfont.ts';

afterEach(() => {
  document.head.replaceChildren();
});

it('turns the preloaded stylesheet into one that applies, and leaves other links alone', () => {
  document.head.innerHTML =
    '<link rel="preload" as="style" href="/font.css"><link rel="icon" href="/favicon.svg">';

  applyWebFont();

  const links = [...document.head.querySelectorAll('link')].map((link) => link.rel);
  expect(links).toEqual(['stylesheet', 'icon']);
});
