import { TargusError, type CaptureMode } from '@targus/core';

import { formatDuration } from '../duration.ts';

export function notConnected(port: number, timeoutMs: number): TargusError {
  return new TargusError(
    'internal',
    `the app did not connect within ${formatDuration(timeoutMs)} on port ${port}: check that ` +
      'it launched, was bundled with EXPO_PUBLIC_TARGUS=true and uses this port, or raise ' +
      '--connect-timeout',
  );
}

export function noIndex(timeoutMs: number): TargusError {
  return new TargusError(
    'internal',
    `the app connected but sent no story index within ${formatDuration(timeoutMs)}: check that ` +
      'it boots into on-device Storybook and that nothing else uses this port',
  );
}

export function noFirstStory(timeoutMs: number): TargusError {
  return new TargusError(
    'internal',
    `the app connected but opened no story within ${formatDuration(timeoutMs)}: Storybook loads ` +
      'every story file first, so look for one that throws, or raise --connect-timeout',
  );
}

/** A global that Storybook did not take: the capture would show the default under the mode's name. */
export function undeclared(
  { name }: CaptureMode,
  refused: Readonly<Record<string, unknown>>,
): string {
  const names = Object.keys(refused).join(', ');
  return (
    `the mode ${name} sets a global the app's Storybook does not have (${names}): add it to ` +
    '`initialGlobals` or `globalTypes` in .rnstorybook/preview'
  );
}
