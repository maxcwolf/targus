import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type ReportedStory,
  type StoryIndexEntry,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { captureStories } from './capture-stories.ts';
import { compareWithCore } from './compare-images.ts';
import { encodeSolidPng } from './solid-png.fake.ts';

const importPath = './src/Button.stories.tsx';
const index: StoryIndexEntry[] = [
  { id: 'button--primary', title: 'UI/Button', name: 'Primary', importPath },
  { id: 'button--busy', title: 'UI/Button', name: 'Busy', importPath },
  { id: 'chat--mine', title: 'Chat', name: 'Mine' },
];
const component = { description: 'The main action', props: [] };
const prop = {
  ...{ type: null, required: false, description: null, defaultValue: null, control: null },
};
const primary: ReportedStory = {
  component,
  description: null,
  args: [{ name: 'label', value: '"Save"' }],
  hasPlay: false,
};

function setup() {
  const channel = createFakeStorybookChannel(index, { supportsModes: true });
  const driver = createFakeDeviceDriver();
  const shot = encodeSolidPng(2, 2, [255, 255, 255, 255]);
  driver.queueScreenshots(...Array.from({ length: 6 }, () => shot));
  const input = {
    channel,
    driver,
    options: { settleMs: 1, stabilityGapMs: 1, renderTimeoutMs: 10, maxAttempts: 1 },
    clock: createFakeClock(),
    sleep: () => Promise.resolve(),
    hash: () => 'a'.repeat(64),
    compareImages: compareWithCore,
  };
  return { channel, input };
}

describe('captureStories and what the stories say of themselves', () => {
  it('collects a component once, and each story that said something', async () => {
    const { channel, input } = setup();
    channel.setDescription('button--primary', primary);
    channel.setDescription('button--busy', { ...primary, component: { ...component, props: [] } });

    const { details } = await captureStories(input);

    const story = { title: 'UI/Button', sourcePath: importPath, description: null, play: 'none' };
    expect(details).toEqual({
      version: 1,
      components: { 'UI/Button': component },
      stories: {
        'button--primary': { ...story, args: primary.args },
        'button--busy': { ...story, args: primary.args },
      },
      thumbnails: {},
    });
  });

  it('gathers the props of a component from all of its stories', async () => {
    const { channel, input } = setup();
    const label = { ...prop, name: 'label', type: 'string' };
    const tone = { ...prop, name: 'tone', description: 'How loud', options: ['"calm"'] };
    channel.setDescription('button--primary', {
      ...primary,
      component: { description: null, props: [label, { ...prop, name: 'tone', type: 'string' }] },
    });
    channel.setDescription('button--busy', {
      ...primary,
      component: { description: 'The main action', props: [tone, { ...prop, name: 'busy' }] },
    });

    const { details } = await captureStories(input);

    expect(details?.components['UI/Button']).toEqual({
      description: 'The main action',
      props: [label, { ...tone, type: 'string' }, { ...prop, name: 'busy' }],
    });
  });
});

describe('captureStories and what cannot be told', () => {
  it('goes without the path of a story file that is too long to store', async () => {
    const { channel, input } = setup();
    channel.setDescription('chat--mine', primary);
    const stories = [
      { id: 'chat--mine', title: 'Chat', name: 'Mine', importPath: 'x'.repeat(600) },
    ];

    const { details } = await captureStories({ ...input, stories });

    expect(details?.stories['chat--mine']).toMatchObject({ sourcePath: null, args: primary.args });
  });

  it('says how the play function went, whichever variant it failed in', async () => {
    const { channel, input } = setup();
    for (const { id } of index) channel.setDescription(id, { ...primary, hasPlay: true });
    channel.setOutcome('button--busy', { kind: 'error', message: 'play function: no button' });
    channel.setOutcome('chat--mine', { kind: 'error', message: 'it threw' });

    const { details } = await captureStories(input);

    expect(Object.values(details?.stories ?? {}).map(({ play }) => play)).toEqual([
      'passed',
      'failed',
      // It threw before its play function ran.
      'none',
    ]);
  });

  it('describes a skipped story too, and goes on when one cannot be described', async () => {
    const { channel, input } = setup();
    const parameters = { delay: null, skip: true };
    channel.setOutcome('button--primary', { kind: 'rendered', parameters });
    channel.setDescription('button--primary', { ...primary, hasPlay: true });
    channel.setDescription('button--busy', { ...primary, args: [{ name: '', value: '' }] });
    const describeStory = (id: string) =>
      id === 'chat--mine' ? Promise.reject(new Error('gone')) : channel.describeStory?.(id);

    const report = await captureStories({
      ...input,
      channel: { ...channel, describeStory: (id) => describeStory(id) ?? Promise.resolve(null) },
    });

    expect(report.stories).toHaveLength(2);
    expect(Object.keys(report.details?.stories ?? {})).toEqual(['button--primary']);
    expect(report.details?.stories['button--primary']?.play).toBe('none');
  });
});
