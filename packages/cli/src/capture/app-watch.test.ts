import {
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  isTargusError,
  type DeviceDriver,
  type FakeDeviceDriver,
  type FakeStorybookChannel,
} from '@targus/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { AppExitedError, crashReportDir, whileAppRuns } from './app-watch.ts';

let driver: FakeDeviceDriver;
let channel: FakeStorybookChannel;

beforeEach(() => {
  driver = createFakeDeviceDriver();
  channel = createFakeStorybookChannel();
});

function watch<T>(work: (signal: AbortSignal) => Promise<T>, watched: DeviceDriver = driver) {
  const input = { driver: watched, channel, bundleId: 'co.example', pollMs: 5 };
  return whileAppRuns(input, 'while it showed a--b', work);
}

const never = new Promise<never>(() => undefined);

describe('whileAppRuns', () => {
  it('returns what the work returns and aborts the signal afterwards', async () => {
    let signal: AbortSignal | undefined;

    const value = await watch((given) => {
      signal = given;
      return Promise.resolve(42);
    });

    expect(value).toBe(42);
    expect(signal?.aborted).toBe(true);
  });

  it('fails at once when the app exits, saying when and naming the crash report folder', async () => {
    const run = watch(() => never);
    driver.exitApp();

    await expect(run).rejects.toBeInstanceOf(AppExitedError);
    await expect(run).rejects.toSatisfy(isTargusError);
    await expect(run).rejects.toThrow(
      `the app co.example exited while it showed a--b, probably a crash: look for its crash ` +
        `report in ${crashReportDir}`,
    );
  });
});

describe('whileAppRuns with a driver that can explain an exit', () => {
  const explaining = (explainExit: () => Promise<string>) => Object.assign(driver, { explainExit });

  it('ends the error with what the device says', async () => {
    const run = watch(
      () => never,
      explaining(() => Promise.resolve('FATAL EXCEPTION: main')),
    );
    driver.exitApp();
    await expect(run).rejects.toThrow(/probably a crash: FATAL EXCEPTION: main$/);
  });

  it('fails all the same when the device says nothing', async () => {
    const run = watch(
      () => never,
      explaining(() => Promise.reject(new Error('gone'))),
    );
    driver.exitApp();
    await expect(run).rejects.toBeInstanceOf(AppExitedError);
  });
});

describe('whileAppRuns when the channel drops', () => {
  it('reports a disconnect when the process is still running', async () => {
    const run = watch(() => {
      channel.disconnect();
      return never;
    });

    await expect(run).rejects.toThrow(
      'the app co.example closed its Storybook channel connection while it showed a--b',
    );
  });

  it('reports an exit when the process is gone too', async () => {
    const run = watch(() => {
      driver.exitApp();
      channel.disconnect();
      return never;
    });

    await expect(run).rejects.toMatchObject({ how: 'exited' });
  });

  it.each([
    ['fails', () => Promise.reject(new Error('the app is gone'))],
    ['ends', () => Promise.resolve('an image of the home screen')],
  ])('says so too when the work %s because of it', async (_how, end) => {
    const run = watch(() => {
      channel.disconnect();
      return Promise.resolve().then(end);
    });

    await expect(run).rejects.toBeInstanceOf(AppExitedError);
  });
});

describe('whileAppRuns and what it cannot tell at once', () => {
  it('watches the app that the work starts in place of one that was gone', async () => {
    channel.disconnect();
    const launch = () => Promise.resolve();

    await watch(() => channel.relaunch?.(launch) ?? never);
    const run = watch(() => {
      channel.disconnect();
      return never;
    });

    await expect(run).rejects.toMatchObject({ how: 'disconnected' });
  });

  it('treats a driver that cannot answer as a running app', async () => {
    const unsure: DeviceDriver = {
      ...driver,
      isAppRunning: () => Promise.reject(new Error('simctl hung')),
    };
    const run = watch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      channel.disconnect();
      return never;
    }, unsure);

    await expect(run).rejects.toThrow(
      'the app co.example closed its Storybook channel connection while it showed a--b',
    );
  });
});

describe('whileAppRuns polling', () => {
  it('lets the work finish while every check finds the app running', async () => {
    const value = await watch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return 'done';
    });

    expect(value).toBe('done');
  });

  it('does not start a check while the previous one is still running', async () => {
    let checks = 0;
    let answer: (running: boolean) => void = () => undefined;
    const slow: DeviceDriver = {
      ...driver,
      isAppRunning: () => {
        checks += 1;
        return new Promise((resolve) => (answer = resolve));
      },
    };
    const run = watch(() => never, slow);

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(checks).toBe(1);
    answer(false);

    await expect(run).rejects.toMatchObject({ how: 'exited' });
  });
});
