import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type FakeDeviceDriver,
  type FakeStorybookChannel,
  type StoryIndexEntry,
} from '@targus/core';

import { ExecError } from '../adapters/exec.adapter.ts';
import { sha256Hex } from '../capture/png.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import type { CaptureCommandDeps } from './capture-deps.ts';
import { portOf } from './capture.fake.ts';
import { androidPlatform } from './native-platform.ts';

/** What an app shows: a story, its mode, and what the device is set to. */
interface Shown {
  readonly storyId: string;
  readonly mode?: string | null;
  readonly appearance?: string;
  readonly contentSize?: string;
}

/** Test-only: the one picture of a story in these settings. */
export function pictureOf({
  storyId,
  mode = null,
  appearance = 'light',
  contentSize = 'l',
}: Shown): Uint8Array {
  const what = [storyId, mode, appearance, contentSize].join(' ');
  const [red = 0, green = 0, blue = 0] = Buffer.from(sha256Hex(Buffer.from(what)), 'hex');
  return encodeSolidPng(4, 8, [red, green, blue, 255]);
}

/**
 * Test-only: an Android emulator with a Storybook on it, whose pictures show what is really on
 * screen. As on Android, a change of a setting ends the screen of the app, and Storybook starts over
 * with its first story and says nothing of it.
 */
export class FakeEmulator {
  readonly lines: string[] = [];
  readonly driver: FakeDeviceDriver;
  readonly channel: FakeStorybookChannel;
  /** Called before each start of the app, with how many there were. */
  onLaunch: (count: number) => void = () => undefined;
  launches = 0;
  private appearance = 'light';
  private contentSize = 'l';
  private storyId: string;
  private mode: string | null = null;

  constructor(private readonly index: readonly StoryIndexEntry[]) {
    this.storyId = '';
    this.driver = this.createDriver();
    this.channel = this.createChannel();
  }

  deps(platform = androidPlatform): CaptureCommandDeps {
    const clock = createFakeClock();
    return {
      exec: (file) => Promise.reject(new ExecError(`${file} is not here`, '')),
      clock,
      sleep: (ms) => {
        clock.advance(ms);
        return Promise.resolve();
      },
      log: (line) => this.lines.push(line),
      openPort: () => Promise.resolve(portOf(this.channel)),
      createDriver: () => this.driver,
      describeSimulator: () =>
        Promise.resolve({
          ...{ name: 'Pixel 7', runtime: 'Android 16 (API 36)', deviceType: null },
          ...{ pixelRatio: 2.625, isIpad: false, systemRegions: () => [] },
        }),
      platform,
      appPollMs: 5,
    };
  }

  /** Storybook opens its first story by itself, without a word. */
  private startOver(): void {
    this.storyId = this.index[0]?.id ?? '';
    this.mode = null;
  }

  private createDriver(): FakeDeviceDriver {
    const driver = createFakeDeviceDriver();
    const recorded = { ...driver };
    driver.setAppearance = (appearance) => {
      this.appearance = appearance;
      this.startOver();
      return recorded.setAppearance(appearance);
    };
    driver.setContentSize = (contentSize) => {
      this.contentSize = contentSize;
      this.startOver();
      return recorded.setContentSize(contentSize);
    };
    driver.launch = async (bundleId, env) => {
      this.launches += 1;
      await recorded.launch(bundleId, env);
      this.startOver();
      this.onLaunch(this.launches);
    };
    driver.screenshot = () => {
      const { storyId, mode, appearance, contentSize } = this;
      return Promise.resolve(pictureOf({ storyId, mode, appearance, contentSize }));
    };
    return driver;
  }

  private createChannel(): FakeStorybookChannel {
    const channel = createFakeStorybookChannel(this.index, { supportsModes: true });
    const select = channel.selectStory.bind(channel);
    channel.selectStory = (storyId, timeoutMs, mode) => {
      this.storyId = storyId;
      this.mode = mode?.name ?? null;
      return select(storyId, timeoutMs, mode);
    };
    return channel;
  }
}
