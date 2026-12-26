import {
  acceptedImageHash,
  approvedImageFrom,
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
 * For each story of `captured` that is neither its baseline nor approved in its place, the image
 * that was approved last in place of that baseline, if any (ADR 0056).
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
    const image = approvedImageFrom(known, from);
    const isApproved = known.some((a) => a.fromHash === from && a.toHash === imageHash);
    return image === null || isApproved ? [] : [{ storyId, variant, imageHash: image }];
  });
}
