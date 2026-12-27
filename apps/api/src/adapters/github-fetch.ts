/** Somebody waits for what GitHub says, so a call that takes longer has failed. */
const timeoutMs = 5_000;

/** Whether GitHub refused because of how often it was asked, which passes. */
function isRateLimit({ status, headers }: Response): boolean {
  return (
    status === 403 && (headers.has('retry-after') || headers.get('x-ratelimit-remaining') === '0')
  );
}

/**
 * `send`, for every call to GitHub, minting a token included: each has a time limit, and the 403 of a
 * rate limit is a 429, so that nobody takes it for a permission the App lacks.
 */
export function githubFetch(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const signal = AbortSignal.timeout(timeoutMs);
    const response = await send(input, { ...init, signal });
    if (!isRateLimit(response)) return response;
    return new Response(response.body, { status: 429, headers: response.headers });
  };
}
