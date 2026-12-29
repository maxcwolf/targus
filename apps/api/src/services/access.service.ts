import { TargusError, type InstallationAccount } from '@targus/core';

import { failureReason } from '../logging/request-log.ts';
import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { CachedMembership } from '../ports/membership-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import type { Principal, Reviewer } from './principal.ts';

const minute = 60 * 1000;
const hour = 60 * minute;

/** How long a cached answer about an org is trusted, by what the answer was. */
export interface AnswerLifetime {
  readonly member: number;
  readonly notMember: number;
}

/**
 * Opening a project, build or image. A refusal is asked again after a minute, so someone who has
 * just accepted an org's invitation is not kept out for an hour (ADR 0053).
 */
const openingLifetime: AnswerLifetime = { member: hour, notMember: minute };

type AccessDeps = Pick<ServiceDeps, 'clock' | 'github' | 'log' | 'memberships' | 'projects'>;

/** The fields of an org that decide who may read its projects. */
export interface OrgAccess {
  readonly orgId: string;
  readonly githubOrg: string;
  readonly installationId: number | null;
  /** The installation's account id, the org's identity; null until read from GitHub. */
  readonly githubAccountId: number | null;
}

/**
 * What targus knows of the reviewer's membership without asking GitHub, or null when it has to
 * ask. A project's "org" can be a personal account (ADR 0012): its owner is recognised by GitHub
 * account id, never by login (ADR 0024). An org without an installation cannot be checked, so
 * nobody gets in.
 */
export function knownAccess(
  reviewer: Reviewer,
  org: OrgAccess,
  cached: CachedMembership | null,
  now: Date,
  lifetime: AnswerLifetime = openingLifetime,
): boolean | null {
  if (org.installationId === null) return false;
  if (org.githubAccountId === reviewer.user.githubId) return true;
  if (cached === null) return null;
  const age = now.getTime() - cached.checkedAt.getTime();
  return age < (cached.member ? lifetime.member : lifetime.notMember) ? cached.member : null;
}

/** Whether what is stored of the org is what GitHub says of its account now. */
function isCurrent(org: OrgAccess, account: InstallationAccount): boolean {
  return org.githubAccountId === account.id && org.githubOrg === account.login;
}

/**
 * Ask GitHub whether the reviewer belongs to the org, and keep the answer. The installation says
 * which account it is on: that account's login today is the one membership is asked about, and is
 * stored, so an org that renames itself keeps its reviewers (ADR 0053). An installation that is
 * gone, or on another account than the stored one, lets nobody in.
 */
export async function askGitHubForAccess(
  deps: AccessDeps,
  { user }: Reviewer,
  org: OrgAccess,
): Promise<boolean> {
  const { installationId } = org;
  if (installationId === null) return false;
  const account = await deps.github.installationAccount(installationId);
  const now = deps.clock.now();
  const sameAccount = org.githubAccountId === null || org.githubAccountId === account?.id;
  if (account === null || !sameAccount) {
    deps.log.warn('org_installation_stale', { org: org.githubOrg, installationId });
    await deps.memberships.set(user.id, org.orgId, false, now);
    return false;
  }
  const orgId = isCurrent(org, account)
    ? org.orgId
    : await deps.projects.connectOrg(org.orgId, { installationId, account });
  const member =
    account.id === user.githubId ||
    (await deps.github.isOrgMember(installationId, account.login, {
      id: user.githubId,
      login: user.login,
    }));
  await deps.memberships.set(user.id, orgId, member, now);
  return member;
}

/**
 * Whether the reviewer belongs to the org: what is known already, else what GitHub says. `cached`
 * is called only when the answer depends on the cache, so a caller that already holds the cached
 * row passes it and one that does not reads it lazily.
 */
export async function canAccessOrg(
  deps: AccessDeps,
  reviewer: Reviewer,
  org: OrgAccess,
  cached: () => Promise<CachedMembership | null>,
): Promise<boolean> {
  const now = deps.clock.now();
  return (
    knownAccess(reviewer, org, null, now) ??
    knownAccess(reviewer, org, await cached(), now) ??
    askGitHubForAccess(deps, reviewer, org)
  );
}

/** Whether the reviewer belongs to the project's GitHub org (see `canAccessOrg`). */
export function canAccessProject(
  deps: AccessDeps,
  reviewer: Reviewer,
  project: Project,
): Promise<boolean> {
  return canAccessOrg(deps, reviewer, { orgId: project.orgId, ...project.org }, () =>
    deps.memberships.get(reviewer.user.id, project.orgId),
  );
}

/** An org whose membership could not be checked, and why, for the request's log line. */
export interface UncheckedOrg {
  readonly githubOrg: string;
  readonly reason: string;
}

/**
 * `check`, except that a failure (the org's App installation suspended or revoked, GitHub down)
 * answers `UncheckedOrg` instead of failing the request. Callers treat it as "no access", the
 * safe default, and report it with `logUnchecked`.
 */
export async function checkOrSkip(
  githubOrg: string,
  check: () => Promise<boolean>,
): Promise<boolean | UncheckedOrg> {
  try {
    return await check();
  } catch (error) {
    return { githubOrg, reason: failureReason(error) };
  }
}

/** One warning on the request's log line for every org this request could not check. */
export function logUnchecked(deps: Pick<ServiceDeps, 'log'>, unchecked: readonly UncheckedOrg[]) {
  if (unchecked.length === 0) return;
  deps.log.warn('org_membership_unchecked', {
    orgs: unchecked.map((org) => org.githubOrg),
    reasons: unchecked.map((org) => org.reason),
  });
}

/**
 * Authorize a read of `project`: a reviewer outside its org gets `forbidden`, and so does one
 * whose membership cannot be checked right now; a project token of another project gets
 * `not_found`.
 */
export async function requireProjectAccess(
  deps: AccessDeps,
  principal: Principal,
  project: Project,
): Promise<void> {
  if (principal.kind === 'project') {
    // Another project's data does not exist as far as this token can tell.
    if (principal.project.id !== project.id) throw new TargusError('not_found', 'not found');
    return;
  }
  const { githubOrg, installationId } = project.org;
  if (installationId === null) {
    throw new TargusError(
      'forbidden',
      `nobody can open the projects of ${githubOrg} until the targus GitHub App is installed there and a targus admin has recorded the installation`,
    );
  }
  const access = await checkOrSkip(githubOrg, () =>
    canAccessProject(deps, principal.reviewer, project),
  );
  if (access === true) return;
  if (access === false) throw new TargusError('forbidden', `you are not a member of ${githubOrg}`);
  logUnchecked(deps, [access]);
  throw new TargusError('forbidden', `your membership of ${githubOrg} cannot be checked right now`);
}

/** A build the principal may read, with its project; `not_found` when there is no such build. */
export async function requireBuildAccess(
  deps: AccessDeps & Pick<ServiceDeps, 'builds'>,
  principal: Principal,
  buildId: string,
): Promise<{ build: BuildRecord; project: Project }> {
  const build = await deps.builds.findAnyById(buildId);
  const project = build === null ? null : await deps.projects.findById(build.projectId);
  if (build === null || project === null) {
    throw new TargusError('not_found', `no build ${buildId}`);
  }
  await requireProjectAccess(deps, principal, project);
  return { build, project };
}

/** A snapshot, the build it is in and its project. */
export interface SnapshotAccess {
  readonly snapshot: SnapshotRecord;
  readonly build: BuildRecord;
  readonly project: Project;
}

/** As `requireBuildAccess`, for a snapshot and the build it is in. */
export async function requireSnapshotAccess(
  deps: AccessDeps & Pick<ServiceDeps, 'builds'>,
  reviewer: Reviewer,
  snapshotId: string,
): Promise<SnapshotAccess> {
  const snapshot = await deps.builds.findSnapshotById(snapshotId);
  if (snapshot === null) throw new TargusError('not_found', `no snapshot ${snapshotId}`);
  const access = await requireBuildAccess(deps, { kind: 'reviewer', reviewer }, snapshot.buildId);
  return { snapshot, ...access };
}
