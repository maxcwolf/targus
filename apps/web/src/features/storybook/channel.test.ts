import { describe, expect, it } from 'vitest';

import { previewRequest, readPreviewEvent } from './channel.ts';

const message = (type: string, ...args: unknown[]): string =>
  JSON.stringify({ key: 'storybook-channel', event: { type, args, from: 'x' }, refId: null });

describe('readPreviewEvent', () => {
  it('reads the story on screen, and its args as Storybook sends them', () => {
    expect(readPreviewEvent(message('currentStoryWasSet', { storyId: 'a--b' }))).toEqual({
      kind: 'selected',
      storyId: 'a--b',
    });
    // Untouched args are the initial ones, so telejson points to those.
    const prepared = message('storyPrepared', {
      id: 'a--b',
      parameters: {},
      initialArgs: { label: 'Go', icon: '_undefined_' },
      argTypes: { label: { control: { type: 'text' } } },
      args: '_duplicate_["event","args","0","initialArgs"]',
    });
    expect(readPreviewEvent(prepared)).toMatchObject({
      kind: 'prepared',
      storyId: 'a--b',
      argTypes: { values: { label: { control: { type: 'text' } } } },
      args: { values: { label: 'Go', icon: undefined } },
    });
    const updated = message('storyArgsUpdated', { storyId: 'a--b', args: { label: 'Stop' } });
    expect(readPreviewEvent(updated)).toEqual({
      kind: 'args',
      storyId: 'a--b',
      args: { values: { label: 'Stop' }, payload: { storyId: 'a--b', args: { label: 'Stop' } } },
    });
    expect(readPreviewEvent(message('storyMissing'))).toEqual({ kind: 'failed' });
  });

  it('takes a story without args as one that has none', () => {
    expect(readPreviewEvent(message('storyPrepared', { id: 'a--b' }))).toMatchObject({
      argTypes: { values: {} },
      args: { values: {} },
    });
  });
});

describe('readPreviewEvent from a page that is up to something', () => {
  it.each([
    ['an event that is not listed', message('setGlobals', {})],
    ['a name every object has', message('constructor', {})],
    ['another key', JSON.stringify({ key: 'other', event: { type: 'storyMissing', args: [] } })],
    [
      'no args at all',
      JSON.stringify({ key: 'storybook-channel', event: { type: 'storyMissing' } }),
    ],
    ['no story id', message('currentStoryWasSet', {})],
    ['a story id that is no text', message('storyPrepared', { id: 7 })],
    ['no payload', message('storyArgsUpdated')],
    ['text that is not JSON', '{"key":"storybook-channel"'],
    ['an object instead of text', { key: 'storybook-channel', event: { type: 'storyMissing' } }],
    ['more than a megabyte', message('currentStoryWasSet', { storyId: 'a', x: 'x'.repeat(1e6) })],
  ])('drops %s', (_, data) => {
    expect(readPreviewEvent(data)).toBeUndefined();
  });
});

describe('previewRequest', () => {
  it('is a message of the channel that Storybook reads', () => {
    const request = previewRequest('updateStoryArgs', {
      storyId: 'a--b',
      updatedArgs: { size: undefined },
    });
    expect(JSON.parse(request)).toEqual({
      key: 'storybook-channel',
      event: {
        type: 'updateStoryArgs',
        args: [{ storyId: 'a--b', updatedArgs: { size: '_undefined_' } }],
        from: 'targus',
      },
    });
  });
});
