import { TargusError } from '@targus/core';

import { formatDuration } from '../duration.ts';

/**
 * The app runs, but something else is on screen. Every picture would show that instead, such as the
 * home screen, and nobody would know, so it ends the run (ADR 0065).
 */
export class NeverInFrontError extends TargusError {
  override readonly name = 'NeverInFrontError';

  constructor(timeoutMs: number) {
    super(
      'internal',
      'the app opened its first story but did not come to the front within ' +
        `${formatDuration(timeoutMs)}: look at the device for something over it, such as a ` +
        'permission prompt at start-up, or raise --connect-timeout on a very busy machine',
    );
  }
}
