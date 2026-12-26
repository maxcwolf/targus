import {
  checkRunName,
  type CheckRunMissing,
  type CheckRunState,
  type CheckRunTarget,
} from '@targus/core';

import { failureReason } from '../logging/request-log.ts';
import type { BuildRecord } from '../ports/build-repository.ts';
import { isSameCapture } from '../ports/newest-per-device.ts';
import type { Project } from '../ports/project-repository.ts';
import { asSeenAt } from './build-lifetime.ts';
import { buildToOpen, checkState } from './check-state.ts';
import type { ServiceDeps } from './deps.ts';

// The check of a commit is a commit status, one per platform and target (ADR 0040, ADR 0056). It
// belongs to the commit and not to a build, so it is always worked out from the builds as they are
// stored: what every device's newest build of the commit adds up to. Whoever changes a build sends
// it, looks again, and sends it once more if somebody else changed something meanwhile. The last
// call to GitHub to finish is therefore always followed by such a look, and the check ends on what
// is stored, whatever order the calls land in (ADR 0026, ADR 0046).
//
// Every write that changes a build marks its check as due, and only a sender that has seen GitHub
// show the stored state takes the mark away. What GitHub could not be told, or a request that died
// did not tell it, is so found again later (check-repair.ts, ADR 0059).

/** What `createCheckRun` left the build with: a check run, or why it has none. */
export type CheckRunOutcome = { readonly id: number } | { readonly missing: CheckRunMissing };

type CheckRunDeps = Pick<ServiceDeps, 'builds' | 'clock' | 'config' | 'github' | 'log'>;

/** How long a claim on creating a check run holds before another request may take it over. */
const claimLifetimeMs = 5 * 60_000;

/** How often one request sends the check at most, while others keep changing it. */
const maxSends = 5;

/** Where a build is reviewed, which is also where its check on a pull request links. */
export function reviewUrlOf(deps: Pick<ServiceDeps, 'config'>, buildId: string): string {
  return `${deps.config.publicUrl}/builds/${buildId}`;
}

/** Run a best-effort call, logging `event` and answering null instead of throwing. */
export async function bestEffort<T>(
  deps: Pick<ServiceDeps, 'log'>,
  event: string,
  call: () => Promise<T>,
): Promise<T | null> {
  try {
    return await call();
  } catch (error) {
    deps.log.warn(event, { reason: failureReason(error) });
    return null;
  }
}

/** GitHub shows the check as it was when it was due since `dueAt`. */
async function settle(
  deps: CheckRunDeps,
  build: BuildRecord,
  dueAt: string | null = build.checkDueAt,
): Promise<void> {
  if (dueAt === null) return;
  await bestEffort(deps, 'check_due_not_cleared', () => deps.builds.clearCheckDue(build.id, dueAt));
}

/** GitHub could not be told: the check stays due, from now, so that it is not tried again at once. */
async function postpone(deps: CheckRunDeps, build: BuildRecord): Promise<void> {
  await bestEffort(deps, 'check_due_not_stored', () =>
    deps.builds.setCheckDue(build.id, deps.clock.now()),
  );
}

/** Where a build's check is sent. */
interface CheckAddress {
  readonly target: CheckRunTarget;
  readonly name: string;
}

function addressOf(installationId: number, project: Project, build: BuildRecord): CheckAddress {
  const target = { installationId, repo: project.repo, headSha: build.sha };
  return { target, name: checkRunName(build) };
}

/** What a commit's check says and where it links. */
interface Check {
  readonly state: CheckRunState;
  readonly url: string;
}

const isSame = (a: Check, b: Check): boolean => JSON.stringify(a) === JSON.stringify(b);

interface CheckRead {
  readonly check: Check;
  /** Whether a newer build of the same device has replaced the build in it. */
  readonly replaced: boolean;
  /** `BuildRecord.checkDueAt`, read together with what the check says. */
  readonly dueAt: string | null;
}

/** What the check of `build`'s commit says now. */
async function readCheck(deps: CheckRunDeps, build: BuildRecord): Promise<CheckRead> {
  const stored = await deps.builds.listNewestForSha(build.projectId, build, build.sha);
  const now = deps.clock.now();
  const newest = stored.map((other) => asSeenAt(other, now));
  return {
    check: {
      state: checkState(newest),
      url: reviewUrlOf(deps, buildToOpen(newest)?.id ?? build.id),
    },
    replaced: newest.some((other) => isSameCapture(other, build) && other.number > build.number),
    dueAt: (newest.find(({ id }) => id === build.id) ?? build).checkDueAt,
  };
}

/**
 * After `sent` was sent: send the check again for as long as it has changed since, and settle it
 * once it has not.
 */
async function followChanges(
  deps: CheckRunDeps,
  { target, name }: CheckAddress,
  build: BuildRecord,
  sent: Check,
): Promise<void> {
  const shown = await bestEffort(deps, 'check_run_update_failed', async () => {
    let last = sent;
    for (let sends = 1; ; sends += 1) {
      const { check, dueAt } = await readCheck(deps, build);
      if (isSame(check, last)) {
        await settle(deps, build, dueAt);
        return true;
      }
      if (sends === maxSends) break;
      await deps.github.updateCheckRun(target, name, check.state, check.url);
      last = check;
    }
    deps.log.warn('check_run_update_superseded', { attempts: maxSends });
    return false;
  });
  if (shown !== true) await postpone(deps, build);
}

/**
 * Say that `build`, which was just opened, is being captured (ADR 0060). Its check run is not created
 * by this: that is for whoever stores its results. Best effort, and not tried again: the results
 * follow in minutes.
 */
export async function reportCheck(
  deps: CheckRunDeps,
  project: Project,
  build: BuildRecord,
): Promise<void> {
  const installationId = project.org.installationId;
  if (installationId === null) return;
  const { target, name } = addressOf(installationId, project, build);
  await bestEffort(deps, 'check_run_report_failed', async () => {
    const { check } = await readCheck(deps, build);
    await deps.github.updateCheckRun(target, name, check.state, check.url);
  });
}

/** What came of asking GitHub for the check run: its id is 0 from the no-op client. */
type Requested = { readonly id: number; readonly sent: Check } | 'replaced' | null;

/** Ask GitHub for the check run; null when it failed. */
function requestCheckRun(
  deps: CheckRunDeps,
  { target, name }: CheckAddress,
  build: BuildRecord,
): Promise<Requested> {
  return bestEffort<Requested>(deps, 'check_run_create_failed', async () => {
    const { check, replaced } = await readCheck(deps, build);
    if (replaced) return 'replaced';
    const { id } = await deps.github.createCheckRun(target, name, check.state, check.url);
    return { id, sent: check };
  });
}

/** Why no check run was stored: the newer build has it (`pending`), GitHub failed, or no App. */
function missingAfter(requested: Requested): CheckRunMissing {
  if (requested === 'replaced') return 'pending';
  return requested === null ? 'failed' : 'no_github_app';
}

/**
 * Create the check run of a build that has its results and store its id, when its org has a GitHub
 * App installation. Two requests that both find the build without one (the results and a review, or
 * two reviews) do not both create one: the creation is claimed first, and the request that loses
 * the claim leaves it to the winner with the outcome `pending` (the build may also have got its
 * check run since it was read). The winner looks for changes only after the id is stored, so that
 * one made while others still left the check to it is not missed. Best effort throughout, since the
 * results or the review are already stored: a GitHub or D1 failure is logged, the claim is
 * released, the check stays due, and the outcome is `failed`.
 */
export async function createCheckRun(
  deps: CheckRunDeps,
  project: Project,
  build: BuildRecord,
): Promise<CheckRunOutcome> {
  const installationId = project.org.installationId;
  if (installationId === null) return { missing: 'no_installation' };
  const address = addressOf(installationId, project, build);
  const claimedAt = deps.clock.now();
  const staleBefore = new Date(claimedAt.getTime() - claimLifetimeMs);
  const claimed = await bestEffort(deps, 'check_run_claim_failed', () =>
    deps.builds.claimCheckRun(build.id, claimedAt, staleBefore),
  );
  if (claimed === null) {
    await postpone(deps, build);
    return { missing: 'failed' };
  }
  if (!claimed) return { missing: 'pending' };
  const requested = await requestCheckRun(deps, address, build);
  if (requested !== null && requested !== 'replaced' && requested.id > 0) {
    const { id, sent } = requested;
    await bestEffort(deps, 'check_run_id_not_stored', () =>
      deps.builds.setCheckRunId(build.id, id),
    );
    await followChanges(deps, address, build, sent);
    return { id };
  }
  await bestEffort(deps, 'check_run_claim_not_released', () =>
    deps.builds.releaseCheckRunClaim(build.id, claimedAt),
  );
  await (requested === null ? postpone(deps, build) : settle(deps, build));
  return { missing: missingAfter(requested) };
}

/** Send the check of a build that has one, unless a newer build of its device has replaced it. */
async function updateCheckRun(
  deps: CheckRunDeps,
  address: CheckAddress,
  build: BuildRecord,
): Promise<void> {
  const sent = await bestEffort(deps, 'check_run_update_failed', async () => {
    const { check, replaced } = await readCheck(deps, build);
    if (replaced) return 'replaced';
    await deps.github.updateCheckRun(address.target, address.name, check.state, check.url);
    return check;
  });
  if (sent === null) await postpone(deps, build);
  else if (sent === 'replaced') await settle(deps, build);
  else await followChanges(deps, address, build, sent);
}

/**
 * Send the check of the commit as its builds now stand, whether or not somebody else is creating the
 * check of `build` right now: that request does not know what was sent over its own.
 */
export async function resendCheckRun(
  deps: CheckRunDeps,
  installationId: number,
  project: Project,
  build: BuildRecord,
): Promise<void> {
  await updateCheckRun(deps, addressOf(installationId, project, build), build);
}

/**
 * Bring the check up to date after a review of `build` was stored, creating it first when the build
 * has none yet (creating it failed when the results came in). When another request created it first,
 * it is updated here, since its creator may have looked for changes before this one was stored; one
 * still being created is left to the claim holder, which looks after storing it. Skipped when the
 * org has no installation, and best effort like `createCheckRun`: a check GitHub could not be told of
 * stays due, and is sent by whoever asks for it next (check-repair.ts).
 */
export async function syncCheckRun(
  deps: CheckRunDeps,
  project: Project,
  build: BuildRecord,
): Promise<void> {
  const installationId = project.org.installationId;
  if (installationId === null) {
    await settle(deps, build);
    return;
  }
  if (build.checkRunId === null) {
    const outcome = await createCheckRun(deps, project, build);
    if ('id' in outcome) return;
    const stored = await bestEffort(deps, 'check_run_reread_failed', () =>
      deps.builds.findAnyById(build.id),
    );
    if ((stored?.checkRunId ?? null) === null) return;
  }
  await updateCheckRun(deps, addressOf(installationId, project, build), build);
}
