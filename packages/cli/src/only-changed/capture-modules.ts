import type { Clock, SkippedStory, SourceModules } from '@targus/core';

import type { CaptureReport } from '../capture/capture-stories.ts';
import type { CaptureRunInfo } from '../capture/manifest.ts';
import { cliBuild } from '../version.ts';
import type { StoryChoice } from './choose-stories.ts';
import { withParts, type FoundModules } from './module-list.ts';

/** The settings of a capture that decide when a story is photographed. */
export interface Timing {
  readonly settle: number;
  readonly stabilityGap: number;
  readonly attempts: number;
}

/**
 * The list with how the stories are captured: each of these can change any story's image. The names
 * are the words a run uses when one differs.
 */
export async function withCaptureFacts(
  found: FoundModules,
  { settle, stabilityGap, attempts }: Timing,
  facts: Readonly<Record<string, string>>,
): Promise<FoundModules> {
  if (!('modules' in found)) return found;
  return withParts(found, 'run', {
    'targus CLI': await cliBuild(),
    ...facts,
    'wait before a screenshot': `${settle}ms, then ${stabilityGap}ms, ${attempts} attempts`,
  });
}

/** What the manifest records so that the run can upload the list and name the baseline. */
export function modulesInfo(
  found: FoundModules,
  choice: StoryChoice | undefined,
): Pick<CaptureRunInfo, 'baselineBuildId' | 'modules'> {
  const modules: SourceModules | null = 'modules' in found ? found.modules : null;
  return { baselineBuildId: choice?.baselineBuildId ?? null, modules };
}

/** The report of a capture that has nothing to capture. */
export function leftOutReport(skipped: readonly SkippedStory[], clock: Clock): CaptureReport {
  return { stories: [], skipped, startedAt: clock.now().toISOString(), durationMs: 0 };
}
