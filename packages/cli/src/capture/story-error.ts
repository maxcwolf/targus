/** What an error result says for a story that threw an error with an empty message. */
export const noErrorMessage = 'the story threw an error with no message';

/**
 * A story's error as the server takes it: never empty, since one empty message would get the
 * whole results body refused. A story may throw `new Error()`, and an older decorator reports
 * its empty message as it is.
 */
export function storyErrorMessage(message: string): string {
  return message.trim() === '' ? noErrorMessage : message;
}

/** What an error result says for whatever kept a story from being captured. */
export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return storyErrorMessage(String(error));
  return error.message.trim() === '' ? `${error.name} thrown with no message` : error.message;
}
