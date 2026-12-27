import { TargusError, type CaptureMode } from '@targus/core';

import { AppHungError } from '../capture/app-hung-error.ts';
import { unfinishedPlay } from '../capture/play-error.ts';
import { formatDuration } from '../duration.ts';
import type { AppConnection } from './app-connection.ts';
import { defaultHangGraceMs } from './channel-options.ts';
import type { ChannelConnections } from './channel-server.ts';
import type { StoryProgress } from './story-tracker.ts';
import type { Waits } from './waits.ts';

export function notConnected(
  { port, unmatched = null }: Pick<ChannelConnections, 'port' | 'unmatched'>,
  timeoutMs: number,
): TargusError {
  return new TargusError(
    'internal',
    `the app did not connect within ${formatDuration(timeoutMs)} on port ${port}: check that ` +
      'it opens Storybook with enableWebsockets on and uses this port (`targus doctor` checks the ' +
      `setup), or raise --connect-timeout${unmatched === null ? '' : `\n  ${unmatched}`}`,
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

/** Why a selection ran out of time in an app that still answers, by how far the story got. */
function selectionTimeout(
  storyId: string,
  timeoutMs: number,
  progress: StoryProgress | undefined,
  isAwake: boolean,
): Error {
  if (progress === 'playing') return new Error(unfinishedPlay(timeoutMs));
  const timeout = `timeout after ${timeoutMs}ms`;
  if (progress !== 'rendered') return new Error(`${timeout} waiting for storyRendered ${storyId}`);
  if (!isAwake) return new Error(`${timeout}: the app is still rendering ${storyId}`);
  return new Error(
    `${timeout}: ${storyId} never mounted inside withTargus. A decorator ` +
      'outside it may have thrown or still be loading (fonts, translations): put withTargus ' +
      'last in `decorators`, so that it reports the error',
  );
}

interface Unanswered {
  readonly storyId: string;
  readonly timeoutMs: number;
  /** Whether the app has answered since the story's `storyRendered`. */
  readonly isAwake: boolean;
  readonly hangGraceMs?: number | undefined;
}

/**
 * Why a selection ran out of time. The app is asked at once whether it hangs (ADR 0057), since the next
 * story would time out in it too; in one that answers it is the story's own failure, without a wait.
 */
export async function unanswered(
  app: AppConnection | undefined,
  waits: Waits,
  { storyId, timeoutMs, isAwake, hangGraceMs = defaultHangGraceMs }: Unanswered,
): Promise<Error> {
  const timeout = selectionTimeout(storyId, timeoutMs, app?.tracker.progressOf(storyId), isAwake);
  if (app === undefined) return timeout;
  const hasAnswered = app.ping();
  const answer = await waits.until(() => hasAnswered() || undefined, hangGraceMs);
  return answer === true ? timeout : new AppHungError(app.heardDuring ?? storyId);
}
