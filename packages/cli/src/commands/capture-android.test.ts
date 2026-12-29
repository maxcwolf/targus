import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { StoryCaptureParameters, StoryIndexEntry, Surface } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { hasCaptureManifest, type CaptureManifest } from '../capture/manifest.ts';
import { sha256Hex } from '../capture/png.ts';
import { SurfaceError } from '../capture/surface-error.ts';
import { variantLabel } from '../capture/variant.ts';
import { FakeEmulator, pictureOf } from './capture-android.fake.ts';
import { runCapture, type CaptureCommandOptions } from './capture.ts';
import { androidPlatform } from './native-platform.ts';

const index: StoryIndexEntry[] = [
  { id: 'a--one', title: 'A', name: 'One' },
  { id: 'a--two', title: 'A', name: 'Two' },
  { id: 'b--three', title: 'B', name: 'Three' },
];

let dir: string;
let emulator: FakeEmulator;

function options(overrides: Partial<CaptureCommandOptions> = {}): CaptureCommandOptions {
  return {
    platform: 'android',
    simulator: { udid: 'emulator-5554' },
    ...{ app: path.join(dir, 'app.apk'), bundleId: 'co.example.app', out: path.join(dir, 'out') },
    ...{ appearance: 'light', port: 7007, settle: 300, stabilityGap: 150 },
    ...{ renderTimeout: 1000, attempts: 1, connectTimeout: 1000 },
    ...overrides,
  };
}

const capture = (overrides: Partial<CaptureCommandOptions> = {}, platform = androidPlatform) =>
  runCapture(options(overrides), emulator.deps(platform));

/** The captures in their order, `error` for one that failed. */
const captured = ({ stories }: CaptureManifest): string[] =>
  stories.map(
    ({ id, variant, error }) => `${variantLabel(id, variant)}${error === null ? '' : ' error'}`,
  );

const hashOf = ({ stories }: CaptureManifest, id: string, variant: string) =>
  stories.find((story) => story.id === id && story.variant === variant)?.hash;

/** Have `storyId` ask for these variants itself. */
function asks(storyId: string, parameters: Partial<StoryCaptureParameters>): void {
  emulator.channel.setOutcome(storyId, {
    kind: 'rendered',
    parameters: { delay: null, skip: false, ...parameters },
  });
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-android-'));
  await writeFile(path.join(dir, 'app.apk'), 'PK');
  emulator = new FakeEmulator(index);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('a capture on Android', () => {
  it('records the emulator, says what it was told to, and puts it back', async () => {
    const { summary } = await capture({ notes: ['Android support is beta'] });

    expect(summary).toMatchObject({
      platform: 'android',
      device: { udid: 'emulator-5554', name: 'Pixel 7', runtime: 'Android 16 (API 36)' },
      ...{ pixelRatio: 2.625, captured: 3, hasModules: false },
    });
    expect(emulator.lines[0]).toBe('Android support is beta');
    expect(emulator.driver.calls.at(-1)).toEqual({ method: 'restore' });
  });

  it('starts the app once when no story asks for another setting', async () => {
    await capture();
    expect(emulator.launches).toBe(1);
  });

  it('repeats at the end what did not work on the device', async () => {
    Object.assign(emulator.driver, { warnings: ['warning: could not set time zone'] });
    await capture();
    expect(emulator.lines.at(-1)).toBe('warning: could not set time zone');
  });
});

describe('a capture on Android in other settings', () => {
  const variants = { appearances: ['light', 'dark'], contentSizes: ['ax5'] } as const;

  it('starts the app once for each setting, and orders the captures as on iOS', async () => {
    const manifest = await capture(variants);

    expect(emulator.launches).toBe(4);
    expect(captured(manifest)).toEqual(
      index.flatMap(({ id }) => [id, `${id}@ax5`, `${id}@dark`, `${id}@dark-ax5`]),
    );
    expect(emulator.lines).toContain('starting the app again, for dark-ax5');
    expect(emulator.lines).toContainEqual(expect.stringMatching(/^dark 2\/3 a--two@dark render=/));
  });

  it('saves the picture of each story in each setting under its own name', async () => {
    const manifest = await capture(variants);

    for (const { id, variant, hash } of manifest.stories) {
      const own = pictureOf({
        storyId: id,
        appearance: variant.includes('dark') ? 'dark' : 'light',
        contentSize: variant.includes('ax5') ? 'ax5' : 'l',
      });
      expect([id, variant, hash]).toEqual([id, variant, sha256Hex(own)]);
    }
  });

  it('would save the first story as another one if it changed them under the app', async () => {
    const live = { ...androidPlatform, settingChanges: 'live' } as const;
    const manifest = await capture({ contentSizes: ['ax5'] }, live);

    const wrong = sha256Hex(pictureOf({ storyId: 'a--one', contentSize: 'ax5' }));
    expect(hashOf(manifest, 'b--three', 'ax5')).toBe(wrong);
  });
});

describe('content below the fold on Android', () => {
  it('is looked for in every session of the app', async () => {
    const cut: Surface = {
      window: { width: 4, height: 8 },
      container: { y: 0, width: 4, height: 8 },
      lists: [{ content: 48, shown: 8, modal: true }],
      ...{ below: 0, above: 0, modal: 0 },
    };
    emulator.channel.setSurface('a--one', () => cut);
    const { stories } = await capture({ limit: 1, contentSizes: ['ax5'] });

    expect(stories.map(({ variant, clipped }) => [variant, clipped])).toEqual([
      ['default', { reason: 'modal', hidden: 40 }],
      ['ax5', { reason: 'modal', hidden: 40 }],
    ]);
  });

  it('is said once and at the end to be missing, whatever the number of sessions', async () => {
    const reason = new SurfaceError('the app does not fill the screen');
    for (const { id } of index) emulator.channel.setSurface(id, () => reason);
    await capture({ contentSizes: ['ax5'] });

    expect(emulator.lines.filter((line) => line.includes('below the fold'))).toEqual([
      'content below the fold is not captured: the app does not fill the screen',
      'warning: content below the fold is not captured: the app does not fill the screen',
    ]);
  });
});

describe('what a story asks for on Android', () => {
  it('is all it is captured in, with --limit as well', async () => {
    asks('a--two', { appearances: ['dark'] });
    expect(captured(await capture({ limit: 2 }))).toEqual(['a--one', 'a--two', 'a--two@dark']);
    expect(emulator.launches).toBe(2);
    expect(emulator.channel.selected).toEqual(['a--one', 'a--two', 'a--two']);
  });

  it('is captured in each of its modes', async () => {
    const mode = (name: string) => ({ name, globals: { density: name }, viewport: null });
    asks('b--three', { modes: [mode('cosy'), mode('compact')], appearances: ['dark'] });

    const manifest = await capture();

    expect(captured(manifest).slice(2)).toEqual([
      ...['b--three@cosy', 'b--three@cosy-dark'],
      ...['b--three@compact', 'b--three@compact-dark'],
    ]);
    const own = pictureOf({ storyId: 'b--three', mode: 'compact', appearance: 'dark' });
    expect(hashOf(manifest, 'b--three', 'compact-dark')).toBe(sha256Hex(own));
  });

  it('fails two variants that would have one name', async () => {
    const mode = (name: string) => ({ name, globals: { density: name }, viewport: null });
    asks('a--one', { modes: [mode('cosy'), mode('cosy-dark')], appearances: ['dark'] });

    expect(captured(await capture({ limit: 1 }))).toEqual([
      ...['a--one@cosy', 'a--one@cosy-dark error', 'a--one@cosy-dark-dark'],
    ]);
  });
});

describe('a story that fails on Android', () => {
  it('has no variants when it failed in the settings of the run', async () => {
    emulator.channel.setOutcome('a--two', { kind: 'error', message: 'boom' });
    expect(captured(await capture({ appearances: ['dark'] }))).toEqual([
      ...['a--one', 'a--one@dark', 'a--two error', 'b--three', 'b--three@dark'],
    ]);
  });

  it('keeps its other captures when it ends the app in one setting', async () => {
    emulator.onLaunch = (count) => {
      if (count > 1) emulator.channel.setOutcome('a--two', { kind: 'disconnect' });
    };
    const manifest = await capture({ appearances: ['dark'] });

    expect(captured(manifest)).toEqual([
      ...['a--one', 'a--one@dark', 'a--two', 'a--two@dark error', 'b--three', 'b--three@dark'],
    ]);
  });

  it('writes nothing when the app does not start again in another setting', async () => {
    emulator.onLaunch = (count) => {
      if (count > 1) emulator.driver.exitApp();
    };
    emulator.channel.relaunch = async (launch) => {
      await launch();
      return new Promise(() => undefined);
    };

    await expect(capture({ appearances: ['dark'] })).rejects.toThrow(
      'the app co.example.app exited as it was started again',
    );
    expect(await hasCaptureManifest(path.join(dir, 'out'))).toBe(false);
    expect(emulator.driver.calls.at(-1)).toEqual({ method: 'restore' });
  });
});
