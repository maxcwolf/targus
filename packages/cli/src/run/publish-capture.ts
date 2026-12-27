import { isBlankPng, isBlankScreen, TargusError, type Clock, type IdGenerator } from '@targus/core';

import { compareWithCore } from '../capture/compare-images.ts';
import { sha256Hex } from '../capture/png.ts';
import { cliVersion } from '../version.ts';
import type { BranchContext } from './ci-context.ts';
import type { LoadedCapture } from './load-capture.ts';
import { noDeviceName, type PreparedTarget } from './prepare-target.ts';
import { runBuild, type RunBuildOutput, type RunGitInfo } from './run-build.ts';
import type { TargusApi } from './targus-api.ts';

/** What the builds of one run have in common. */
export interface PublishContext {
  readonly api: TargusApi;
  readonly git: RunGitInfo;
  readonly ci: BranchContext;
  /** The builds accept their own changes. */
  readonly autoAccept: boolean;
}

export interface PublishDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  /** Told how the upload gets on, and what went wrong without stopping the run. */
  readonly log: (line: string) => void;
}

/** Publish `capture` as a build of `prepared`. */
export async function publishCapture(
  capture: LoadedCapture,
  { scope, device: named }: PreparedTarget,
  { api, git, ci, autoAccept }: PublishContext,
  { clock, ids, log }: PublishDeps,
): Promise<RunBuildOutput> {
  const device = named ?? capture.deviceName;
  if (device === null) throw new TargusError('bad_request', noDeviceName);
  return runBuild({
    ...capture,
    ...{ git, ci, autoAccept, api, clock, ids, log, warn: log, device, cliVersion },
    leftOutAgainst: capture.baselineBuildId,
    ciUrl: ci.url,
    target: scope.target,
    compareImages: compareWithCore,
    hash: sha256Hex,
    isBlank: capture.platform === 'web' ? isBlankPng : isBlankScreen,
  });
}
