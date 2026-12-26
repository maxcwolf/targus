import { maxResultsBytes, shortened, type SubmitResultsRequest } from '@targus/core';

/** How many bytes `value` takes in the body: UTF-8, with what JSON escapes. */
const sizeOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));

/** `text` cut until it takes at most `max` bytes in the body, or is a single character. */
function cutTo(text: string, max: number): string {
  let cut = text;
  for (let size = sizeOf(cut); size > max && cut.length > 1; size = sizeOf(cut)) {
    cut = shortened(cut, Math.max(1, Math.floor((cut.length * max) / size)));
  }
  return cut;
}

/**
 * The results with their error texts cut further when they do not fit in what the server takes: a
 * run in which thousands of stories fail with a long message must still reach it.
 */
export function withinRequest(request: SubmitResultsRequest): SubmitResultsRequest {
  if (sizeOf(request) <= maxResultsBytes) return request;
  const { results } = request;
  const failed = results.filter(({ error }) => error !== null).length;
  const others = sizeOf({ ...request, results: results.map((r) => ({ ...r, error: null })) });
  const share = Math.floor((maxResultsBytes - others) / Math.max(1, failed));
  return {
    ...request,
    results: results.map((result) =>
      result.error === null ? result : { ...result, error: cutTo(result.error, share) },
    ),
  };
}
