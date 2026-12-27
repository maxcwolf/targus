import { describe, expect, it } from 'vitest';

import { evaluate } from './evaluate.fake.ts';
import { inPage } from './in-page.ts';
import {
  pendingAssets,
  stopAnimations,
  waitForAssets,
  type AssetsWindow,
} from './web-page-scripts.ts';

function fakeImage(src: string, complete: boolean) {
  const listeners: (() => void)[] = [];
  return {
    complete,
    currentSrc: '',
    src,
    loading: 'lazy',
    addEventListener: (event: string, listener: () => void) => {
      if (event === 'load') listeners.push(listener);
    },
    load: () => {
      for (const listener of listeners) listener();
    },
  };
}

function assetsWindow(
  images: ReturnType<typeof fakeImage>[],
  order: string[] = [],
  fonts: { family: string; status: string }[] = [],
): AssetsWindow {
  return {
    document: { images, fonts: Object.assign(fonts, { ready: Promise.resolve() }) },
    __targus: {
      outcome: Promise.resolve({ kind: 'rendered' }),
      renders: 1,
      playing: false,
      lateError: null,
      previewError: null,
      store: () => undefined,
      pause: () => Promise.resolve(),
      nextFrame: () => {
        order.push('frame');
        return Promise.resolve();
      },
    },
  };
}

describe('waitForAssets', () => {
  it('loads lazy images, then waits for every image and two frames', async () => {
    const order: string[] = [];
    const unfinished = fakeImage('b.png', false);
    const images = [fakeImage('a.png', true), unfinished];
    const done = waitForAssets(assetsWindow(images, order)).then(() => order.push('done'));
    expect(images.map((image) => image.loading)).toEqual(['eager', 'eager']);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual([]);
    unfinished.load();
    await done;
    expect(order).toEqual(['frame', 'frame', 'done']);
  });
});

describe('pendingAssets', () => {
  it('names the images and fonts that are still loading', () => {
    const chosen = { ...fakeImage('small.png', false), currentSrc: 'large.png' };
    const images = [fakeImage('a.png', true), fakeImage('b.png', false), chosen];
    const fonts = [
      { family: 'Inter', status: 'loading' },
      { family: 'Lato', status: 'loaded' },
    ];
    expect(evaluate(inPage(pendingAssets), assetsWindow(images, [], fonts))).toEqual([
      'b.png',
      'large.png',
      'the font Inter',
    ]);
  });
});

describe('stopAnimations', () => {
  it('ends finite animations, cancels endless ones and leaves the paused alone', () => {
    const calls: string[] = [];
    const animation = (name: string, endTime: number | null, playbackRate = 1) => ({
      effect: endTime === null ? null : { getComputedTiming: () => ({ endTime }) },
      playbackRate,
      finish: () => calls.push(`finish ${name}`),
      cancel: () => calls.push(`cancel ${name}`),
    });
    const animations = [
      animation('fade', 300),
      animation('spin', Infinity),
      animation('paused', 300, 0),
      animation('nothing', null),
    ];
    evaluate(inPage(stopAnimations), { document: { getAnimations: () => animations } });
    expect(calls).toEqual(['finish fade', 'cancel spin']);
  });
});
