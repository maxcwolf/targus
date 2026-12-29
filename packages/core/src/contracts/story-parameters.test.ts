import { defaultContentSize } from './content-size.ts';
import { describe, expect, it } from 'vitest';

import {
  maxStoryDelayMs,
  type ParsedStoryParameters,
  parseStoryParameters,
  StoryParametersPayload,
} from './story-parameters.ts';

/** The error message of a rejected value, or null when it was accepted. */
function messageOf(parsed: ParsedStoryParameters): string | null {
  return parsed.ok ? null : parsed.message;
}

describe('parseStoryParameters', () => {
  it('applies the defaults when a story sets nothing', () => {
    const defaults = { ok: true, parameters: { delay: null, skip: false } };
    expect(parseStoryParameters(undefined)).toEqual(defaults);
    expect(parseStoryParameters(null)).toEqual(defaults);
    expect(parseStoryParameters({})).toEqual(defaults);
  });

  it('keeps skip, delay, both, and ignores unknown keys', () => {
    expect(parseStoryParameters({ skip: true })).toEqual({
      ok: true,
      parameters: { delay: null, skip: true },
    });
    expect(parseStoryParameters({ delay: 500, future: 'x' })).toEqual({
      ok: true,
      parameters: { delay: 500, skip: false },
    });
    expect(parseStoryParameters({ delay: maxStoryDelayMs, skip: false })).toEqual({
      ok: true,
      parameters: { delay: maxStoryDelayMs, skip: false },
    });
  });

  it('rejects a delay out of bounds or of the wrong type, naming the field', () => {
    for (const delay of [-1, maxStoryDelayMs + 1, '500', Number.NaN]) {
      expect(messageOf(parseStoryParameters({ delay }))).toMatch(
        /^invalid parameters\.targus: delay: /,
      );
    }
  });

  it('skips a story whose other parameters are invalid', () => {
    expect(parseStoryParameters({ skip: true, delay: -1, modes: 'none' })).toEqual({
      ok: true,
      parameters: { delay: null, skip: true },
    });
  });

  it('rejects a non-boolean skip and a parameters.targus that is not an object', () => {
    expect(messageOf(parseStoryParameters({ skip: 'yes' }))).toMatch(
      /^invalid parameters\.targus: skip: /,
    );
    expect(messageOf(parseStoryParameters(true))).toBe(
      'invalid parameters.targus: Invalid input: expected object, received boolean',
    );
  });
});

describe('StoryParametersPayload', () => {
  it('needs a story id and passes the raw parameters through', () => {
    const payload = { storyId: 's', targus: { delay: 1 }, chromatic: { disable: true } };
    expect(StoryParametersPayload.parse(payload)).toEqual(payload);
    expect(StoryParametersPayload.safeParse({ storyId: '' }).success).toBe(false);
  });

  it('accepts a payload without a targus key, as the decorator sends for a story with none', () => {
    expect(StoryParametersPayload.parse({ storyId: 's' })).toEqual({ storyId: 's' });
  });
});

describe('parseStoryParameters with contentSizes', () => {
  it('keeps each size once, in order, without the default size', () => {
    const parsed = parseStoryParameters({ contentSizes: ['ax5', 'l', 'xs', 'ax5'] });

    expect(parsed).toEqual({
      ok: true,
      parameters: { delay: null, skip: false, contentSizes: ['ax5', 'xs'] },
    });
    expect(defaultContentSize).toBe('l');
  });

  it('refuses a size it does not know, by name', () => {
    const parsed = parseStoryParameters({ contentSizes: ['huge'] });

    expect(messageOf(parsed)).toMatch(/contentSizes\.0/);
  });
});

describe('parseStoryParameters appearances', () => {
  it('keeps the list, an empty one too, which turns the project default off', () => {
    for (const appearances of [['light', 'dark'], ['dark'], []]) {
      expect(parseStoryParameters({ appearances })).toEqual({
        ok: true,
        parameters: { delay: null, skip: false, appearances },
      });
    }
  });

  it('rejects one that iOS does not have', () => {
    expect(messageOf(parseStoryParameters({ appearances: ['sepia'] }))).toMatch(
      /^invalid parameters\.targus: appearances\.0: /,
    );
  });
});
