import { describe, expect, it } from 'vitest';

import { launchChromium, type PlaywrightModule } from './chromium.adapter.ts';

function fakePlaywright(options: { failLaunch?: Error; failContext?: Error } = {}) {
  const state = {
    closed: 0,
    launchOptions: null as unknown,
    contexts: [] as unknown[],
    disconnect: (): void => undefined,
  };
  const page = { on: () => undefined };
  const browser = {
    version: () => '141.0.1',
    once: (_event: 'disconnected', listener: () => void) => {
      state.disconnect = listener;
    },
    close: () => {
      state.closed += 1;
      return Promise.resolve();
    },
    newContext: (contextOptions: unknown) => {
      state.contexts.push(contextOptions);
      if (options.failContext) return Promise.reject(options.failContext);
      return Promise.resolve({ newPage: () => Promise.resolve(page) });
    },
  };
  const module = {
    chromium: {
      launch: (launchOptions: unknown) => {
        state.launchOptions = launchOptions;
        return options.failLaunch ? Promise.reject(options.failLaunch) : Promise.resolve(browser);
      },
    },
  };
  return { module: module as unknown as PlaywrightModule, state };
}

const viewport = { width: 1200, height: 900 };

describe('launchChromium', () => {
  it('opens each page in a context of its own, with the determinism defaults', async () => {
    const { module, state } = fakePlaywright();
    const session = await launchChromium({ pixelRatio: 2 }, () => Promise.resolve(module));
    expect(session.browser).toBe('chromium 141.0.1');
    expect(state.launchOptions).toEqual({
      args: ['--disable-partial-raster'],
      ...{ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false },
    });
    await session.openPage(viewport);
    await session.openPage({ width: 390, height: 844 });
    const context = {
      viewport,
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
      colorScheme: 'light',
      locale: 'en-US',
      timezoneId: 'UTC',
    };
    expect(state.contexts).toEqual([
      context,
      { ...context, viewport: { width: 390, height: 844 } },
    ]);
    await session.close();
    expect(state.closed).toBe(1);
  });

  it('says when the browser is gone', async () => {
    const { module, state } = fakePlaywright();
    const session = await launchChromium({ pixelRatio: 1 }, () => Promise.resolve(module));
    state.disconnect();
    await expect(session.gone).resolves.toBeUndefined();
  });
});

describe('launchChromium when it cannot', () => {
  it('explains a missing playwright-core', async () => {
    await expect(
      launchChromium({ pixelRatio: 1 }, () => Promise.reject(new Error('not found'))),
    ).rejects.toThrow(/^web capture needs the playwright-core package/);
  });

  it('explains a browser that will not start, with the first line of the reason', async () => {
    const { module } = fakePlaywright({
      failLaunch: new Error("Executable doesn't exist at /x\nmore detail"),
    });
    await expect(launchChromium({ pixelRatio: 1 }, () => Promise.resolve(module))).rejects.toThrow(
      "cannot start Chromium (Executable doesn't exist at /x): run in the " +
        'mcr.microsoft.com/playwright image that matches your playwright-core version, or ' +
        'install the browser with `npx playwright-core install chromium`',
    );
    const odd = fakePlaywright({ failLaunch: 'weird' as unknown as Error });
    await expect(
      launchChromium({ pixelRatio: 1 }, () => Promise.resolve(odd.module)),
    ).rejects.toThrow(/^cannot start Chromium \(weird\)/);
  });

  it('passes on why a page cannot be opened', async () => {
    const { module } = fakePlaywright({ failContext: new Error('no context') });
    const session = await launchChromium({ pixelRatio: 1 }, () => Promise.resolve(module));
    await expect(session.openPage(viewport)).rejects.toThrow('no context');
  });
});
