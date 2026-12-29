import type { Approval } from '@targus/core';

/** The story and hash pair an approval is of: its identity. */
export type ApprovalIdentity = Pick<
  Approval,
  'projectId' | 'storyId' | 'variant' | 'fromHash' | 'toHash'
>;

/** A story, and the image its approved changes start from: null for a story that was `new`. */
export type ApprovedFrom = Pick<Approval, 'storyId' | 'variant' | 'fromHash'>;

/** The `approvals` table (plan.md section 6, rule 3). */
export interface ApprovalRepository {
  /** Every approval of a project, oldest first. They are never pruned, so no request reads them. */
  listForProject(projectId: string): Promise<Approval[]>;
  /**
   * The approvals of `changes` alone, oldest first: what a build is judged with. Its cost follows
   * from the stories asked for, not from how much the project ever approved (ADR 0060).
   */
  listFrom(projectId: string, changes: readonly ApprovedFrom[]): Promise<Approval[]>;
  /**
   * Record an approval unless the project already has one of the same story, variant and hash
   * pair, in which case the existing one stands. `id` comes from the `IdGenerator` port.
   */
  create(id: string, approval: Approval): Promise<void>;
  /** Remove every approval of this story moving `fromHash` to `toHash`. */
  delete(
    projectId: string,
    storyId: string,
    variant: string,
    fromHash: string | null,
    toHash: string,
  ): Promise<void>;
}

/** The order approvals are listed in: by time, and by id at the same time. */
export function oldestFirst(
  a: { readonly approvedAt: Date; readonly id: string },
  b: { readonly approvedAt: Date; readonly id: string },
): number {
  const byTime = a.approvedAt.getTime() - b.approvedAt.getTime();
  if (byTime !== 0) return byTime;
  return a.id < b.id ? -1 : 1;
}
