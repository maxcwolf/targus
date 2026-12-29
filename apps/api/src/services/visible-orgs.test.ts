import { describe, expect, it } from 'vitest';

import { newProject } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps, type TestDeps } from '../../test/support/in-memory.ts';
import {
  createUnreachableGitHub,
  GitHubStatusError,
} from '../../test/support/unreachable-github.ts';
import { listProjects } from './project.service.ts';
import { maxOrgChecks } from './visible-orgs.ts';

const hour = 60 * 60 * 1000;

/** `count` orgs, `org-00` and so on, each with a project and an installation of its own. */
async function manyOrgs(deps: TestDeps, count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const key = String(index).padStart(2, '0');
    await deps.projects.create(newProject(key, { installationId: 100 + index }));
  }
}

const orgsOf = ({ projects }: Awaited<ReturnType<typeof listProjects>>) =>
  projects.map((project) => project.githubOrg);

describe('listing projects on a server with many orgs', () => {
  it('asks GitHub about a limited number, says so, and goes on where it stopped', async () => {
    // The reviewer's org is the last one in name order.
    const github = createRecordingGitHub({ 'org-24': ['octocat'] });
    const deps = createTestDeps({ github });
    await manyOrgs(deps, 25);
    const reviewer = await signInReviewer(deps, 'octocat');

    expect((await listProjects(deps, reviewer)).incomplete).toBe(true);
    expect(github.membershipChecks).toHaveLength(maxOrgChecks);

    expect((await listProjects(deps, reviewer)).incomplete).toBe(true);
    const third = await listProjects(deps, reviewer);
    expect(orgsOf(third)).toEqual(['org-24']);
    expect(third.incomplete).toBe(false);
    expect(github.membershipChecks).toHaveLength(25);

    // Everything is cached now, refusals too.
    await listProjects(deps, reviewer);
    expect(github.membershipChecks).toHaveLength(25);
  });

  it('asks about the orgs the reviewer was in before any other', async () => {
    const github = createRecordingGitHub({ 'org-19': ['octocat'] });
    const deps = createTestDeps({ github });
    await manyOrgs(deps, 20);
    const reviewer = await signInReviewer(deps, 'octocat');
    await listProjects(deps, reviewer);
    await listProjects(deps, reviewer);
    deps.clock.advance(hour);
    github.membershipChecks.splice(0);

    const listed = await listProjects(deps, reviewer);

    expect(orgsOf(listed)).toEqual(['org-19']);
    expect(github.membershipChecks[0]).toEqual({ org: 'org-19', login: 'octocat' });
    expect(github.membershipChecks).toHaveLength(maxOrgChecks);
  });
});

describe('listing projects when an org cannot be checked', () => {
  it('still gets to every other org when many can never be checked', async () => {
    const recording = createRecordingGitHub(['octocat']);
    // Every installation but the last is suspended.
    const github = {
      ...recording,
      installationAccount: (id: number) =>
        id === 114 ? recording.installationAccount(id) : Promise.reject(new GitHubStatusError(403)),
    };
    const deps = createTestDeps({ github });
    await manyOrgs(deps, 15);
    const reviewer = await signInReviewer(deps, 'octocat');

    let listed = await listProjects(deps, reviewer);
    for (let again = 0; again < 15 && listed.projects.length === 0; again += 1) {
      deps.clock.advance(1000);
      listed = await listProjects(deps, reviewer);
    }

    expect(orgsOf(listed)).toHaveLength(1);
  });

  it('says the list is incomplete only to someone who was in that org', async () => {
    const deps = createTestDeps({ github: createRecordingGitHub(['octocat']) });
    await manyOrgs(deps, 2);
    const member = await signInReviewer(deps, 'octocat');
    const stranger = await signInReviewer(deps, 'stranger');
    expect(orgsOf(await listProjects(deps, member))).toEqual(['org-00', 'org-01']);
    deps.clock.advance(hour);
    const failing = { ...deps, github: createUnreachableGitHub([], ['example-org'], 500) };

    expect(await listProjects(failing, member)).toEqual({ projects: [], incomplete: true });
    expect(await listProjects(failing, stranger)).toEqual({ projects: [], incomplete: false });
  });
});
