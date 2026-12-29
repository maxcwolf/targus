import { describe, expect, it } from 'vitest';

import { createFakeDeviceDriver } from './device-driver.fake.ts';
import { createFakeStorybookChannel } from './storybook-channel.fake.ts';

describe('createFakeDeviceDriver', () => {
  it('records every call in order with its arguments', async () => {
    const driver = createFakeDeviceDriver();
    const overrides = { time: '9:41', batteryLevel: 100, cellularBars: 4 };

    await driver.boot();
    await driver.silenceSystemNotices();
    await driver.reduceMotion();
    await driver.setAppearance('dark');
    await driver.setContentSize('xl');
    await driver.install('/apps/ExampleApp.app');
    await driver.launch('co.example', { A: '1' });
    await driver.setStatusBar(overrides);
    await driver.restore();
    await driver.shutdown();

    expect(driver.calls).toEqual([
      { method: 'boot' },
      { method: 'silenceSystemNotices' },
      { method: 'reduceMotion' },
      { method: 'setAppearance', appearance: 'dark' },
      { method: 'setContentSize', contentSize: 'xl' },
      { method: 'install', appPath: '/apps/ExampleApp.app' },
      { method: 'launch', bundleId: 'co.example', env: { A: '1' } },
      { method: 'setStatusBar', overrides },
      { method: 'restore' },
      { method: 'shutdown' },
    ]);
  });
});

describe('createFakeDeviceDriver answers', () => {
  it('returns queued screenshots in order and then repeats the last one', async () => {
    const driver = createFakeDeviceDriver();
    const first = Uint8Array.of(1);
    const second = Uint8Array.of(2);
    driver.queueScreenshots(first, second);

    expect(await driver.screenshot()).toBe(first);
    expect(await driver.screenshot()).toBe(second);
    expect(await driver.screenshot()).toBe(second);
    expect(driver.calls).toHaveLength(3);
  });

  it('returns empty bytes when nothing was ever queued', async () => {
    expect(await createFakeDeviceDriver().screenshot()).toEqual(new Uint8Array());
  });

  it('reports the app running until it exits, and running again after a relaunch', async () => {
    const driver = createFakeDeviceDriver();

    expect(await driver.isAppRunning('co.example')).toBe(true);
    driver.exitApp();
    expect(await driver.isAppRunning('co.example')).toBe(false);
    await driver.launch('co.example', {});
    expect(await driver.isAppRunning('co.example')).toBe(true);
    expect(driver.calls).toEqual([{ method: 'launch', bundleId: 'co.example', env: {} }]);
  });
});

describe('createFakeStorybookChannel', () => {
  const index = [{ id: 'button--primary', title: 'Button', name: 'Primary' }];

  it('returns a copy of its index', async () => {
    const channel = createFakeStorybookChannel(index);

    expect(await channel.getIndex()).toEqual(index);
    expect(await createFakeStorybookChannel().getIndex()).toEqual([]);
  });

  it('renders by default and records each selection', async () => {
    const channel = createFakeStorybookChannel(index);

    expect(await channel.selectStory('button--primary', 100)).toEqual({ kind: 'rendered' });
    expect(channel.selected).toEqual(['button--primary']);
  });

  it('plays back scripted errors and timeouts', async () => {
    const channel = createFakeStorybookChannel(index);
    channel.setOutcome('a', { kind: 'error', message: 'No QueryClient set' });
    channel.setOutcome('b', { kind: 'timeout' });

    expect(await channel.selectStory('a', 100)).toEqual({
      kind: 'error',
      message: 'No QueryClient set',
    });
    await expect(channel.selectStory('b', 250)).rejects.toThrow('timeout after 250ms');
  });

  it('shows the selected story, unless scripted otherwise', () => {
    const channel = createFakeStorybookChannel(index);
    channel.queueShown('a', { kind: 'replaced', by: 'b' });
    channel.queueShown('a', { kind: 'error', message: 'late' });

    expect(channel.shownStory?.('a')).toEqual({ kind: 'replaced', by: 'b' });
    expect(channel.shownStory?.('a')).toEqual({ kind: 'error', message: 'late' });
    expect(channel.shownStory?.('a')).toEqual({ kind: 'shown' });
    expect(channel.decorated).toBe(true);
    expect(createFakeStorybookChannel(index, { decorated: false }).decorated).toBe(false);
  });
});

describe('createFakeStorybookChannel surfaces', () => {
  it('has stories that fit, and lays the others out as scripted', async () => {
    const channel = createFakeStorybookChannel();
    const own = { height: null, offset: 0 };
    const fits = await channel.surface?.('short', own);
    channel.setSurface('tall', ({ height }) => ({
      window: { width: 393, height: 852 },
      container: { y: 0, width: 393, height: height ?? 852 },
      lists: [],
      below: 100,
      above: 0,
      modal: null,
    }));
    channel.setSurface('broken', () => new Error('no container'));

    expect(fits).toMatchObject({ below: 0, lists: [] });
    expect(await channel.surface?.('tall', { height: 900, offset: 0 })).toMatchObject({
      container: { height: 900 },
      below: 100,
    });
    await expect(channel.surface?.('broken', own)).rejects.toThrow('no container');
    expect(channel.surfaceRequests.map(({ storyId }) => storyId)).toEqual([
      'short',
      'tall',
      'broken',
    ]);
  });
});

describe('createFakeStorybookChannel leftovers', () => {
  it('says which story animates', async () => {
    const channel = createFakeStorybookChannel();
    channel.setAnimating('spinner');

    expect(await channel.isAnimating?.()).toBe(false);
    await channel.selectStory('spinner', 100);
    expect(await channel.isAnimating?.()).toBe(true);
  });

  it('has a dialog open from the story that opens it until a relaunch', async () => {
    const channel = createFakeStorybookChannel();
    channel.setOpensDialog('alert');
    let launched = 0;

    await channel.selectStory('alert', 100);
    await channel.selectStory('next', 100);
    expect(channel.dialogOpened).toBe(true);
    await channel.relaunch?.(() => Promise.resolve(void (launched += 1)));
    expect(channel.dialogOpened).toBe(false);
    expect(launched).toBe(1);
  });
});

describe('createFakeStorybookChannel connection', () => {
  const index = [{ id: 'button--primary', title: 'Button', name: 'Primary' }];

  it('disconnects when told to', async () => {
    const channel = createFakeStorybookChannel(index);
    let disconnected = false;
    void channel.whenDisconnected().then(() => (disconnected = true));

    await Promise.resolve();
    expect(disconnected).toBe(false);
    channel.disconnect();
    await channel.whenDisconnected();
    expect(disconnected).toBe(true);
  });

  it('disconnects on a scripted disconnect, until the app is started again', async () => {
    const channel = createFakeStorybookChannel(index);
    channel.setOutcome('button--primary', { kind: 'disconnect' });

    await expect(channel.selectStory('button--primary', 100)).rejects.toThrow('the app is gone');
    await channel.whenDisconnected();
    await channel.relaunch?.(() => Promise.resolve());
    let disconnected = false;
    void channel.whenDisconnected().then(() => (disconnected = true));
    await Promise.resolve();

    expect(disconnected).toBe(false);
  });

  it('follows a change of the settings at once', async () => {
    const channel = createFakeStorybookChannel(index);
    let isDark = false;
    const change = () => Promise.resolve(void (isDark = true));

    const wanted = { appearance: 'dark', isOtherSize: false } as const;

    expect(await channel.followSettings?.(change, wanted, 100)).toBe('drawn');
    expect(isDark).toBe(true);
  });

  it('reports whether it was closed', async () => {
    const channel = createFakeStorybookChannel();

    expect(channel.closed).toBe(false);
    await channel.close();
    expect(channel.closed).toBe(true);
  });
});
