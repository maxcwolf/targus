import type { GitHubClient, RepoPermission } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { newProject } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { GitHubStatusError } from '../../test/support/unreachable-github.ts';
import { readOnlyReason } from './project-access.service.ts';

/** `readOnlyReason` for a member, when GitHub is asked for their permission and does `answer`. */
async function reasonWhen(answer: () => Promise<RepoPermission[]>): Promise<string | null> {
  const github: GitHubClient = { ...createRecordingGitHub(['octocat']), repoPermissions: answer };
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('ro', { installationId: 42 }));
  return readOnlyReason(deps, await signInReviewer(deps, 'octocat'), project);
}

describe('readOnlyReason', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is what GitHub said, when it said no', async () => {
    expect(await reasonWhen(() => Promise.resolve(['read']))).toMatch(/needs write access/);
    expect(await reasonWhen(() => Promise.reject(new GitHubStatusError(403)))).toMatch(
      /GitHub refused to answer/,
    );
    expect(await reasonWhen(() => Promise.resolve(['write']))).toBeNull();
  });

  it('is nothing when GitHub said nothing', async () => {
    expect(await reasonWhen(() => Promise.reject(new GitHubStatusError(502)))).toBeNull();
  });

  it('does not keep the settings waiting for a slow GitHub', async () => {
    const reason = reasonWhen(() => new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(3000);

    expect(await reason).toBeNull();
  });
});
