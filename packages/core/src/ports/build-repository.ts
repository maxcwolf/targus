import type { BuildScope } from '../baseline/resolve-baseline.ts';
import type { Build } from '../contracts/build.ts';
import type { Snapshot } from '../contracts/snapshot.ts';

/** Fields the caller supplies when a build is opened; the repository assigns `number`. */
export type NewBuild = Omit<Build, 'number'>;

/**
 * Persistence for builds and their snapshots (plan.md section 6). The API adapter is
 * `D1BuildRepository`. Every query is scoped by project, and projects by org (ADR 0007).
 */
export interface BuildRepository {
  /** Insert a build, assigning the next per-project build number. */
  create(build: NewBuild): Promise<Build>;
  /** Read one build of a project, or `null` when it does not exist in that project. */
  findById(projectId: string, buildId: string): Promise<Build | null>;
  /**
   * The baseline of a build of `scope`, as `resolveBaseline` picks it: the best build that can be
   * one on the first of `shas` that has any. `shas` is the merge base followed by its first-parent
   * ancestors. A build of another platform or target is never a baseline (ADR 0056).
   */
  findBaselineForShas(
    projectId: string,
    scope: BuildScope,
    shas: readonly string[],
  ): Promise<Build | null>;
  /** Every snapshot of a build. */
  listSnapshots(buildId: string): Promise<Snapshot[]>;
}
