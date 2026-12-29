/** Long enough for a hiccup to pass, short enough for a reviewer who waits for the answer. */
const retryDelayMs = 300;

/** GitHub is overloaded, broken or could not be reached; Octokit gives the last status 500. */
function isTransient(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) return false;
  return error.status === 429 || (typeof error.status === 'number' && error.status >= 500);
}

/** `send`, once more when it fails in a way that may pass by itself. For calls that may repeat. */
export async function retryTransient<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (!isTransient(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    return send();
  }
}
