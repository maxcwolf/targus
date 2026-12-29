import {
  maxResultsBytes,
  maxStoryErrorLength,
  SubmitResultsRequest,
  type StoryResult,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { errorResult } from './story-result.ts';
import { withinRequest } from './within-request.ts';

const capture = { png: null, hash: null, width: 0, height: 0, renderMs: 0, captureMs: 0 };

/** The results of `count` stories that failed with `text`, as long as the server keeps it. */
function failed(count: number, text: string, idLength = 20): SubmitResultsRequest {
  const error = text.repeat(Math.ceil(maxStoryErrorLength / text.length));
  const results = Array.from({ length: count }, (_, index): StoryResult => {
    const id = `chat--${String(index)}`.padEnd(idLength, 'x');
    const story = { id, variant: 'default', title: 'Chat', name: 'Mine' };
    const how = { attempts: 1, stable: false, blank: null };
    return errorResult({ ...story, ...capture, ...how, error }, undefined);
  });
  return { results, skipped: [], durationMs: 1, maxDiffPixels: 20 };
}

const bytesOf = (request: SubmitResultsRequest) => Buffer.byteLength(JSON.stringify(request));

describe('withinRequest', () => {
  it.each([
    ['plain text', 3000, 'x'],
    ['Japanese text, of three bytes a character', 3000, 'エラー'],
    ['a stack, whose line ends JSON escapes', 3000, '\n\t"at"'],
    ['the most stories a build may have', 8000, 'エラー'],
  ])('cuts the errors of a run that would be refused: %s', (_name, count, text) => {
    const request = failed(count, text);
    expect(bytesOf(request)).toBeGreaterThan(maxResultsBytes);

    const sent = withinRequest(request);

    expect(bytesOf(sent)).toBeLessThanOrEqual(maxResultsBytes);
    expect(bytesOf(sent)).toBeGreaterThan(maxResultsBytes * 0.95);
    expect(SubmitResultsRequest.parse(sent)).toEqual(sent);
  });

  it('leaves whole what fits', () => {
    const request = failed(1000, 'x');

    expect(withinRequest(request)).toEqual(request);
  });

  it('leaves the other stories alone, and something of every error, when ids alone are too much', () => {
    const request = failed(8000, 'x', 500);

    const { results } = withinRequest(request);

    expect(results.map(({ storyId }) => storyId)).toEqual(
      request.results.map(({ storyId }) => storyId),
    );
    expect(results.every(({ error }) => error === '…')).toBe(true);
  });
});
