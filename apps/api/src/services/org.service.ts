import type { Installation, OrgRecord } from '../ports/project-repository.ts';
import { failureReason } from '../logging/request-log.ts';
import type { ServiceDeps } from './deps.ts';

type OrgDeps = Pick<ServiceDeps, 'github' | 'log' | 'projects'>;

/**
 * Whether an org row without an account id is the installation's account. A login proves nothing,
 * since it changes hands: only the installation stored on the row says whose it is, so a row whose
 * installation is gone, or cannot be read now, is not claimed. A row with no installation was made
 * by an admin, and only an admin (`byLogin`) can say it is this account.
 */
async function isSameAccount(
  deps: OrgDeps,
  org: OrgRecord,
  { installationId, account }: Installation,
  byLogin: boolean,
): Promise<boolean> {
  if (org.installationId === null) return byLogin;
  if (org.installationId === installationId) return true;
  try {
    const owner = await deps.github.installationAccount(org.installationId);
    return owner?.id === account.id;
  } catch (error) {
    deps.log.warn('org_account_unknown', { org: org.githubOrg, reason: failureReason(error) });
    return false;
  }
}

/**
 * Bring what is stored of an account up to date with the installation it has now: after the App
 * was reinstalled, the account renamed, or its org row made before the account id was known
 * (ADR 0053). Rows that turn out to be the same account become one.
 */
export async function claimOrg(
  deps: OrgDeps,
  installation: Installation,
  { byLogin }: { readonly byLogin: boolean },
): Promise<void> {
  const { installationId, account } = installation;
  for (const org of await deps.projects.findOrgsFor(installation)) {
    const known = org.githubAccountId !== null;
    const isCurrent =
      known && org.installationId === installationId && org.githubOrg === account.login;
    if (isCurrent) continue;
    if (known || (await isSameAccount(deps, org, installation, byLogin))) {
      await deps.projects.connectOrg(org.orgId, installation);
    }
  }
}
