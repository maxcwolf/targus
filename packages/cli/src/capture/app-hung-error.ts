import { TargusError } from '@targus/core';

/**
 * The app is running and connected but its JavaScript has stopped, as an endless loop does. No
 * later story can render, so the capture ends instead of timing out on each one (ADR 0057).
 */
export class AppHungError extends TargusError {
  override readonly name = 'AppHungError';

  /** `storyId` is the story that was selected when the app fell silent. */
  constructor(readonly storyId: string) {
    super(
      'internal',
      `the app stopped responding while it showed ${storyId}: look for an endless loop in that ` +
        'story, or leave it out with `parameters.targus.skip`; the partial capture was discarded',
    );
  }
}
