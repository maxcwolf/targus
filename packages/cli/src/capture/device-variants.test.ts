import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type CaptureMode,
  type DeviceDriverCall,
  type StoryCaptureParameters,
  type StoryIndexEntry,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { fakeCaptureDevice } from './capture-device.fake.ts';
import { captureStories, type CaptureDevice } from './capture-stories.ts';
import {
  DeviceSwitch,
  extraSettings,
  variantName,
  type DeviceRunSettings,
} from './device-variants.ts';
import { encodeSolidPng } from './solid-png.fake.ts';

const light: DeviceRunSettings = { appearance: 'light' };
const none: StoryCaptureParameters = { delay: null, skip: false };

/** The variants a story gets after its default one. */
const namesOf = (parameters: StoryCaptureParameters | undefined, run: DeviceRunSettings) =>
  extraSettings(parameters, run).map((settings) => variantName(null, settings, run));

describe('extraSettings', () => {
  it('captures every appearance at every size, without the default', () => {
    const both = { ...none, appearances: ['light', 'dark'], contentSizes: ['ax5'] } as const;

    expect(namesOf(both, light)).toEqual(['ax5', 'dark', 'dark-ax5']);
    expect(namesOf({ ...none, appearances: ['dark', 'dark'] }, light)).toEqual(['dark']);
    expect(namesOf(undefined, light)).toEqual([]);
  });

  it('names the appearance that is not the one of the run', () => {
    expect(namesOf({ ...none, appearances: ['light', 'dark'] }, { appearance: 'dark' })).toEqual([
      'light',
    ]);
  });

  it('takes the list of the project unless the story sets one, even an empty one', () => {
    const run = { ...light, appearances: ['light', 'dark'], contentSizes: ['l', 'xs'] } as const;

    expect(namesOf(none, run)).toEqual(['xs', 'dark', 'dark-xs']);
    expect(namesOf(undefined, run)).toEqual(['xs', 'dark', 'dark-xs']);
    expect(namesOf({ ...none, contentSizes: [] }, run)).toEqual(['dark']);
    expect(namesOf({ ...none, appearances: [], contentSizes: ['ax1'] }, run)).toEqual(['ax1']);
  });
});

describe('variantName', () => {
  it('joins mode, appearance and size, each only when it is not the default', () => {
    const ax5 = { appearance: 'dark', contentSize: 'ax5' } as const;

    expect(variantName('compact', ax5, light)).toBe('compact-dark-ax5');
    expect(variantName('compact', { ...ax5, appearance: 'light' }, light)).toBe('compact-ax5');
    expect(variantName(null, { appearance: 'light', contentSize: 'l' }, light)).toBe('default');
  });
});

describe('DeviceSwitch', () => {
  it('sets a setting again after a call for it failed', async () => {
    const driver = createFakeDeviceDriver();
    const setAppearance = driver.setAppearance.bind(driver);
    let fails = 1;
    driver.setAppearance = (appearance) =>
      fails-- > 0 ? Promise.reject(new Error('no')) : setAppearance(appearance);
    const change = new DeviceSwitch(driver, { appearance: 'light', contentSize: 'l' }, {}, 100);

    await expect(change.to({ appearance: 'dark', contentSize: 'l' })).rejects.toThrow('no');
    await change.to({ appearance: 'light', contentSize: 'l' });
    await change.to({ appearance: 'light', contentSize: 'l' });

    expect(driver.calls).toEqual([{ method: 'setAppearance', appearance: 'light' }]);
  });
});

const index: StoryIndexEntry[] = [
  { id: 'a--one', title: 'A', name: 'One' },
  { id: 'b--two', title: 'B', name: 'Two' },
];

function setup(parameters: Partial<StoryCaptureParameters>, device: Partial<CaptureDevice> = {}) {
  const clock = createFakeClock();
  const channel = createFakeStorybookChannel(index, { supportsModes: true });
  const driver = createFakeDeviceDriver();
  driver.queueScreenshots(encodeSolidPng(4, 8, [255, 255, 255, 255]));
  channel.setOutcome('a--one', { kind: 'rendered', parameters: { ...none, ...parameters } });
  const input = {
    channel,
    driver,
    device: { ...fakeCaptureDevice(driver, channel), ...device },
    options: { settleMs: 300, stabilityGapMs: 150, renderTimeoutMs: 10000, maxAttempts: 3 },
    clock,
    sleep: (ms: number) => {
      clock.advance(ms);
      return Promise.resolve();
    },
    hash: (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64'),
    compareImages: () => ({ ratio: 0, diffPixels: 0, sizeChanged: false, diffPng: null }),
  } as const;
  return { channel, driver, input };
}

/** What the device was set to, in order. */
const settingsOf = (calls: readonly DeviceDriverCall[]): string[] =>
  calls.flatMap((call) => {
    if (call.method === 'setAppearance') return [call.appearance];
    return call.method === 'setContentSize' ? [call.contentSize] : [];
  });

describe('captureStories on a device', () => {
  it('captures appearances and sizes, and puts both back before the next story', async () => {
    const { channel, driver, input } = setup({ appearances: ['dark'], contentSizes: ['ax5'] });

    const report = await captureStories(input);

    expect(report.stories.map(({ id, variant }) => `${id}@${variant}`)).toEqual([
      ...['a--one@default', 'a--one@ax5', 'a--one@dark', 'a--one@dark-ax5'],
      'b--two@default',
    ]);
    expect(settingsOf(driver.calls)).toEqual(['ax5', 'dark', 'l', 'ax5', 'light', 'l']);
    expect(channel.selected).toEqual(['a--one', 'b--two']);
  });

  it('takes the story down before it puts the device back', async () => {
    const { channel, driver, input } = setup({ contentSizes: ['ax5'] });
    let before: string[] = [];
    channel.takeDownStory = () => {
      before = settingsOf(driver.calls);
    };

    await captureStories(input);

    expect(before).toEqual(['ax5']);
    expect(settingsOf(driver.calls)).toEqual(['ax5', 'l']);
  });

  it('adds the settings to each mode', async () => {
    const mode = (name: string): CaptureMode => ({ name, globals: { name }, viewport: null });
    const { input } = setup({ modes: [mode('brand'), mode('plain')] }, { appearances: ['dark'] });

    const report = await captureStories(input);

    expect(report.stories.map(({ variant }) => variant)).toEqual([
      ...['brand', 'brand-dark', 'plain', 'plain-dark'],
      ...['default', 'dark'],
    ]);
  });

  it('fails a name that two variants would share', async () => {
    const mode = (name: string): CaptureMode => ({ name, globals: { name }, viewport: null });
    const { input } = setup({ modes: [mode('a'), mode('a-dark')], appearances: ['dark'] });

    const report = await captureStories({ ...input, stories: index.slice(0, 1) });

    expect(report.stories.map(({ variant, error }) => [variant, error])).toEqual([
      ['a', null],
      ['a-dark', 'two variants of this story are named a-dark: rename a mode'],
      ['a-dark-dark', null],
    ]);
  });
});

describe('captureStories on a device with a story that opens a native dialog', () => {
  it('starts the app anew before the story after one that opened a native dialog', async () => {
    const { channel, driver, input } = setup({ appearances: ['dark'] });
    channel.setOpensDialog('a--one');

    const report = await captureStories(input);

    expect(report.stories.map(({ error }) => error)).toEqual([null, null, null]);
    const methods = driver.calls.map((call) => call.method);
    // To see whether the dialog is the first story's own, then before the second.
    expect(methods.filter((method) => method === 'launch')).toHaveLength(2);
    expect(methods.lastIndexOf('setAppearance')).toBeLessThan(methods.lastIndexOf('launch'));
    expect(channel.dialogOpened).toBe(false);
  });

  it('starts the app anew for another text size, not to open a second dialog', async () => {
    const { channel, driver, input } = setup({ appearances: ['dark'], contentSizes: ['ax5'] });
    channel.setOpensDialog('a--one');

    const report = await captureStories({ ...input, stories: index.slice(0, 1) });

    expect(report.stories.map(({ variant, error }) => [variant, error])).toEqual([
      ...[['default', null], ['ax5', null], ['dark', null], ['dark-ax5', null]], // prettier-ignore
    ]);
    const steps = driver.calls.flatMap((call) => {
      if (call.method === 'launch') return ['launch'];
      if (call.method === 'setAppearance') return [call.appearance];
      return call.method === 'setContentSize' ? [call.contentSize] : [];
    });
    const once = ['ax5', 'launch', 'dark', 'l', 'launch', 'ax5', 'launch', 'light', 'l'];
    // Once more in a new app, to see whether the dialog is the story's own.
    expect(steps).toEqual([...once, 'launch', ...once]);
    expect(channel.selected).toHaveLength(8);
  });

  it('fails the size that it cannot set before it starts the app anew', async () => {
    const { channel, driver, input } = setup({ contentSizes: ['ax5'] });
    channel.setOpensDialog('a--one');
    const setContentSize = driver.setContentSize.bind(driver);
    driver.setContentSize = (size) =>
      size === 'ax5' ? Promise.reject(new Error('no')) : setContentSize(size);

    const report = await captureStories(input);

    expect(report.stories.map(({ id, variant, error }) => [id, variant, error])).toEqual([
      ['a--one', 'default', null],
      ['a--one', 'ax5', 'no'],
      ['b--two', 'default', null],
    ]);
  });

  it('ends the run when the app does not come back', async () => {
    const { channel, input } = setup({});
    channel.setOpensDialog('a--one');
    channel.relaunch = () => Promise.reject(new Error('the app did not connect'));

    await expect(captureStories(input)).rejects.toThrow('the app did not connect');
  });
});
