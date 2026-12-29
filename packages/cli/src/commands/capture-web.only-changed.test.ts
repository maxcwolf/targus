import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { arch, tmpdir } from 'node:os';
import path from 'node:path';

import { createFakeClock } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeBrowser } from '../adapters/browser-page.fake.ts';
import type { ChooseStories } from '../only-changed/choose-stories.ts';
import { fakeIndex, fakeModules } from '../only-changed/modules.fake.ts';
import { systemVersion } from '../capture/system-version.ts';
import { runWebCapture, systemName, type WebCaptureDeps } from './capture-web.ts';

let storybook: string;

beforeEach(async () => {
  storybook = await mkdtemp(path.join(tmpdir(), 'targus-web-modules-'));
});

afterEach(async () => {
  await rm(storybook, { recursive: true, force: true });
});

const entries = Object.fromEntries(fakeIndex.map((story) => [story.id, story]));

/** A browser that lists the stories of `fakeIndex` and must open none of them. */
function depsOf(browser: FakeBrowser, lines: string[]): WebCaptureDeps {
  return {
    clock: createFakeClock(),
    fetch: () => Promise.resolve(Response.json({ v: 5, entries })),
    sleep: () => Promise.resolve(),
    log: (line) => lines.push(line),
    launch: () =>
      Promise.resolve({
        openPage: (size) => browser.openPage(size),
        ...{ gone: browser.gone, browser: 'chromium 141.0.1' },
        close: () => Promise.resolve(),
      }),
    serve: () => Promise.resolve({ url: 'http://sb', close: () => Promise.resolve() }),
  };
}

describe('runWebCapture --only-changed', () => {
  it('gives the module list to the choice, and opens no story that is left out', async () => {
    const bundled = { list: fakeModules(), written: [] };
    await writeFile(path.join(storybook, 'targus-modules.json'), JSON.stringify(bundled));
    await writeFile(path.join(storybook, 'iframe.html'), '<html></html>');
    const leaveOut = vi.fn(() =>
      fakeIndex.map(({ id }) => ({ storyId: id, reason: 'unaffected' as const })),
    );
    const choose = vi.fn<ChooseStories>(() =>
      Promise.resolve({ baselineBuildId: 'build-41', allLeftOut: null, leaveOut }),
    );
    const browser = new FakeBrowser({});
    const lines: string[] = [];
    const manifest = await runWebCapture(
      {
        ...{ storybook, choose, out: path.join(storybook, 'out') },
        ...{ viewport: { width: 1200, height: 900 }, pixelRatio: 1 },
        ...{ settle: 0, stabilityGap: 0, renderTimeout: 1000, attempts: 2 },
      },
      depsOf(browser, lines),
    );

    expect(browser.visited).toEqual([]);
    expect(leaveOut).toHaveBeenCalledWith(fakeIndex);
    expect(manifest.summary).toMatchObject({
      ...{ storyCount: 0, baselineBuildId: 'build-41', hasModules: true, skipped: leaveOut() },
    });
    expect(choose.mock.calls[0]?.[0]).toMatchObject({
      modules: {
        parts: {
          'run:browser': 'chromium 141.0.1',
          'run:system': `${systemName()} ${await systemVersion()} ${arch()}`,
          'run:viewport': '1200x900',
          'run:pixel ratio': '1',
          'run:wait before a screenshot': '0ms, then 0ms, 2 attempts',
        },
      },
    });
    expect(lines.join()).not.toContain('warning');
  });
});
