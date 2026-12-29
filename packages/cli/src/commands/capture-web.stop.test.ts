import { EventEmitter } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ChromiumOptions } from '../adapters/chromium.adapter.ts';
import { runWebCapture, type WebCaptureOptions } from './capture-web.ts';
import { webHarness, webOptions } from './capture-web.fake.ts';

let out: string;
let lines: string[];

beforeEach(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'targus-web-capture-'));
  lines = [];
});

afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

const options = (overrides: Partial<WebCaptureOptions> = {}) => webOptions(out, overrides);
const harness = () => webHarness(lines);

describe('runWebCapture when it is stopped', () => {
  it('ends with the signal that stopped it, not with a crash, and blames no story', async () => {
    const { deps, browser, events } = harness();
    const signals = new EventEmitter();
    const stopped = {
      ...deps,
      signals,
      sleep: async () => {
        signals.emit('SIGTERM', 'SIGTERM');
        await new Promise((resolve) => setTimeout(resolve, 5));
        browser.crash();
      },
    };

    const run = runWebCapture(options({ settle: 1, filter: 'a--one' }), stopped);

    await expect(run).rejects.toMatchObject({ message: 'stopped by SIGTERM', exitCode: 143 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events.slice(-2)).toEqual(['browser closed', 'server closed']);
    expect(lines.filter((line) => line.includes('ERROR'))).toEqual([]);
    expect(lines.at(-1)).toMatch(/^stopping: closing the browser/);
    expect(await readdir(out)).toEqual([]);
    expect(signals.listenerCount('SIGTERM')).toBe(0);
  });

  it('closes a browser that was still starting when it was stopped', async () => {
    const { deps, events } = harness();
    const signals = new EventEmitter();
    const slow = {
      ...deps,
      signals,
      launch: async (launchOptions: ChromiumOptions) => {
        signals.emit('SIGINT', 'SIGINT');
        await new Promise((resolve) => setTimeout(resolve, 5));
        return deps.launch(launchOptions);
      },
    };

    await expect(runWebCapture(options(), slow)).rejects.toMatchObject({ exitCode: 130 });
    expect(events.slice(-2)).toEqual(['browser closed', 'server closed']);
  });
});
