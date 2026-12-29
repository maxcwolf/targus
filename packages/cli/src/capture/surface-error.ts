/**
 * What the trouble is with: the app, so that no story can be measured, this story, or neither can
 * be told, since the app does not answer.
 */
export type SurfaceTrouble = 'app' | 'story' | 'silence';

/**
 * The app cannot show the story at another height, or not say what is hidden, and the message says
 * what somebody can do about it. An app that is gone or closed is any other error: that is not
 * about the story's height.
 */
export class SurfaceError extends Error {
  override readonly name = 'SurfaceError';

  constructor(
    message: string,
    readonly trouble: SurfaceTrouble = 'app',
  ) {
    super(message);
  }
}
