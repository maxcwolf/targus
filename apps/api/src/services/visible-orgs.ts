import type { CachedMembership } from '../ports/membership-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import {
  askGitHubForAccess,
  checkOrSkip,
  knownAccess,
  logUnchecked,
  type AnswerLifetime,
  type OrgAccess,
  type UncheckedOrg,
} from './access.service.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';

type VisibleOrgsDeps = Pick<ServiceDeps, 'clock' | 'github' | 'log' | 'memberships' | 'projects'>;

/**
 * The most orgs one list asks GitHub about. Each can take four calls (its account, a token, the
 * reviewer's login, their membership), and a Worker on the free plan may make 50 per request.
 */
export const maxOrgChecks = 10;

const hour = 60 * 60 * 1000;

/**
 * A list meets every org on the server, most of them not the reviewer's, so here a refusal counts
 * for as long as a membership does. Opening a project asks again sooner (access.service.ts).
 */
const listLifetime: AnswerLifetime = { member: hour, notMember: hour };

export interface VisibleOrgs {
  /** The ids of the orgs the reviewer belongs to. */
  readonly ids: ReadonlySet<string>;
  /** Whether an org the reviewer may belong to was left out, because it could not be checked. */
  readonly incomplete: boolean;
}

/** An org GitHub has to be asked about, with the last answer, however old. */
interface OpenQuestion {
  readonly org: OrgAccess;
  readonly last: CachedMembership | null;
}

/**
 * The orgs one list asks about: those the reviewer belonged to first, then the others from a place
 * that moves with the time. An org that cannot be checked is never settled, so always starting at
 * the same place would let a few suspended installations keep the rest from being asked about.
 */
function nextToAsk(open: readonly OpenQuestion[], now: Date): readonly OpenQuestion[] {
  const members = open.filter(({ last }) => last?.member === true);
  const others = open.filter(({ last }) => last?.member !== true);
  const start = Math.floor(now.getTime() / 1000) % Math.max(others.length, 1);
  return [...members, ...others.slice(start), ...others.slice(0, start)].slice(0, maxOrgChecks);
}

/**
 * Which orgs of `projects` the reviewer belongs to. One query answers for the orgs asked about in
 * the last hour; GitHub is asked about at most `maxOrgChecks` of the others, all at once, and the
 * next list asks about further ones. An org GitHub cannot answer for (its installation suspended, GitHub
 * failing) is left out rather than failing the list, and named once on the request's log line.
 */
export async function visibleOrgs(
  deps: VisibleOrgsDeps,
  reviewer: Reviewer,
  projects: readonly Project[],
): Promise<VisibleOrgs> {
  const orgs = new Map(projects.map(({ orgId, org }) => [orgId, { orgId, ...org }]));
  const memberships = await deps.memberships.listFor(reviewer.user.id);
  const now = deps.clock.now();
  const ids = new Set<string>();
  const open: OpenQuestion[] = [];
  for (const org of orgs.values()) {
    const last = memberships.get(org.orgId) ?? null;
    const known = knownAccess(reviewer, org, last, now, listLifetime);
    if (known === true) ids.add(org.orgId);
    if (known === null) open.push({ org, last });
  }

  const answers = await Promise.all(
    nextToAsk(open, now).map(async ({ org, last }) => {
      const ask = () => askGitHubForAccess(deps, reviewer, org);
      return { org, last, access: await checkOrSkip(org.githubOrg, ask) };
    }),
  );
  let incomplete = open.length > maxOrgChecks;
  const unchecked: UncheckedOrg[] = [];
  for (const { org, last, access } of answers) {
    if (access === true) ids.add(org.orgId);
    if (typeof access === 'boolean') continue;
    unchecked.push(access);
    // Any other org's trouble is not this reviewer's concern: they were never seen in it.
    if (last?.member === true) incomplete = true;
  }
  logUnchecked(deps, unchecked);
  return { ids, incomplete };
}
