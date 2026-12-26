import type { Platform } from '@targus/core';

import type {
  QuarantinedStory,
  QuarantineRepository,
} from '../../src/ports/quarantine-repository.ts';

// The in-memory double of the quarantine repository. Nothing in the API writes the table yet, so a
// test adds to `all`, as the adapters' contract suite inserts rows.

export interface QuarantineRow extends QuarantinedStory {
  readonly projectId: string;
  readonly platform: Platform;
}

export interface InMemoryQuarantine extends QuarantineRepository {
  readonly all: QuarantineRow[];
}

export function createInMemoryQuarantine(): InMemoryQuarantine {
  const all: QuarantineRow[] = [];
  return {
    all,
    listForPlatform: (projectId, platform) =>
      Promise.resolve(
        all
          .filter((row) => row.projectId === projectId && row.platform === platform)
          .map(({ storyId, variant }) => ({ storyId, variant })),
      ),
  };
}
