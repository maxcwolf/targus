import {
  acceptedImageHash,
  approvedImagesFrom,
  type Approval,
  type BaselineEntry,
  type CreateBuildRequest,
  type Snapshot,
} from '@targus/core';

import type { ApprovedFrom } from '../ports/approval-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { storyKey } from './quarantine.ts';

// The images a build's captures are measured against: its baseline's, and the approved ones.

/** The accepted image of every story of a build (plan.md section 6, rule 5), skipping none. */
export function baselineEntries(snapshots: readonly Snapshot[]): BaselineEntry[] {
  return snapshots.flatMap((snapshot) => {
    const imageHash = acceptedImageHash(snapshot);
    return imageHash === null
      ? []
      : [{ storyId: snapshot.storyId, variant: snapshot.variant, imageHash }];
  });
}

/** Approvals of each story, by `storyKey`, oldest first. */
export type ApprovalsByStory = ReadonlyMap<string, readonly Approval[]>;

/** The approvals the stories of `changes` have for a change from their image, and no others. */
export async function loadApprovals(
  deps: Pick<ServiceDeps, 'approvals'>,
  projectId: string,
  changes: readonly ApprovedFrom[],
): Promise<ApprovalsByStory> {
  const byStory = new Map<string, Approval[]>();
  if (changes.length === 0) return byStory;
  for (const approval of await deps.approvals.listFrom(projectId, changes)) {
    const key = storyKey(approval);
    const known = byStory.get(key);
    if (known === undefined) byStory.set(key, [approval]);
    else known.push(approval);
  }
  return byStory;
}

/**
 * How many approved images a capture is measured against at most, the ones approved last: each is a
 * download and a diff for the CLI.
 */
const maxOfferedImages = 5;

/**
 * For each story of `captured` that is neither its baseline nor approved in its place, the images
 * approved last in place of that baseline (ADR 0056). They are several when the story looks different
 * on two targets, or in two pull requests: an approval does not say of which it is. The newest comes
 * last, since a CLI that predates several of them takes the last one of a story.
 */
export async function approvedImages(
  deps: Pick<ServiceDeps, 'approvals'>,
  projectId: string,
  captured: CreateBuildRequest['snapshots'],
  baselines: readonly BaselineEntry[],
): Promise<BaselineEntry[]> {
  const accepted = new Map(baselines.map((entry) => [storyKey(entry), entry.imageHash]));
  const differing = captured.filter((s) => accepted.get(storyKey(s)) !== s.imageHash);
  const changes = differing.map(({ storyId, variant }) => {
    const fromHash = accepted.get(storyKey({ storyId, variant })) ?? null;
    return { storyId, variant, fromHash };
  });
  const approvals = await loadApprovals(deps, projectId, changes);
  return differing.flatMap(({ storyId, variant, imageHash }) => {
    const key = storyKey({ storyId, variant });
    const from = accepted.get(key) ?? null;
    const known = approvals.get(key) ?? [];
    const isApproved = known.some((a) => a.fromHash === from && a.toHash === imageHash);
    const offered = isApproved ? [] : approvedImagesFrom(known, from).slice(-maxOfferedImages);
    return offered.map((image) => ({ storyId, variant, imageHash: image }));
  });
}
