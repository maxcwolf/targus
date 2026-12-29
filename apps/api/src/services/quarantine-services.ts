import type {
  ListQuarantineResponse,
  QuarantineRequest,
  QuarantineResponse,
  StoryFlakiness,
} from '@targus/core';

import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import {
  getFlakiness,
  listQuarantine,
  quarantineStory,
  releaseStory,
} from './quarantine.service.ts';

/** The use-cases of quarantined stories, part of `Services`. */
export interface QuarantineServices {
  listQuarantine(reviewer: Reviewer, projectId: string): Promise<ListQuarantineResponse>;
  quarantineStory(
    reviewer: Reviewer,
    snapshotId: string,
    request: QuarantineRequest,
  ): Promise<QuarantineResponse>;
  releaseStory(reviewer: Reviewer, snapshotId: string): Promise<QuarantineResponse>;
  getFlakiness(reviewer: Reviewer, snapshotId: string): Promise<StoryFlakiness>;
}

export function bindQuarantineServices(deps: ServiceDeps): QuarantineServices {
  return {
    listQuarantine: (reviewer, projectId) => listQuarantine(deps, reviewer, projectId),
    quarantineStory: (reviewer, snapshotId, request) =>
      quarantineStory(deps, reviewer, snapshotId, request),
    releaseStory: (reviewer, snapshotId) => releaseStory(deps, reviewer, snapshotId),
    getFlakiness: (reviewer, snapshotId) => getFlakiness(deps, reviewer, snapshotId),
  };
}
