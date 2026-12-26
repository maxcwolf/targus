import { describe, expect, it } from 'vitest';

import { newBuild } from '../fixtures.ts';
import { completionOf, records, type BuildHarness } from './build-harness.ts';

// `abandon` closes the builds whose results never came. It looks at every project, so these
// builds are older than any other suite's.

type Harness = () => BuildHarness;

const minute = 60_000;
/** Minutes after an instant long before every other test's builds. */
const at = (minutes: number) => new Date(Date.UTC(2001, 0, 1) + minutes * minute);

async function open(
  { repository }: BuildHarness,
  projectId: string,
  id: string,
  minutes: number,
  status: 'in_progress' | 'passed' = 'in_progress',
): Promise<void> {
  const createdAt = at(minutes).toISOString();
  await repository.create(newBuild(id, projectId, { createdAt, status }));
}

async function closesTheOldestFirst(harness: BuildHarness): Promise<void> {
  const { repository, seedProject } = harness;
  const [a, b] = [await seedProject('ab-a'), await seedProject('ab-b')];
  await open(harness, a, 'ab-3', 3);
  await open(harness, a, 'ab-done', 0, 'passed');
  await open(harness, b, 'ab-1', 1);
  await open(harness, a, 'ab-2', 2);
  await open(harness, a, 'ab-late', 10);

  const closed = await repository.abandon(at(10), at(20), 2);

  expect(closed.map((build) => build.id)).toEqual(['ab-1', 'ab-2']);
  expect(closed[0]).toEqual(await repository.findAnyById('ab-1'));
  expect(closed[0]).toMatchObject({
    projectId: b,
    status: 'failed',
    abandonedAt: at(20).toISOString(),
    checkDueAt: at(20).toISOString(),
    completedAt: null,
  });
  expect((await repository.abandon(at(10), at(30), 9)).map((build) => build.id)).toEqual(['ab-3']);
  expect(await repository.abandon(at(10), at(30), 9)).toEqual([]);
  expect(await repository.findAnyById('ab-done')).toMatchObject({ status: 'passed' });
  expect(await repository.findAnyById('ab-late')).toMatchObject({ status: 'in_progress' });
}

async function takesLateResults(harness: BuildHarness): Promise<void> {
  const { repository, seedProject, approvals } = harness;
  const projectId = await seedProject('ab-results');
  await open(harness, projectId, 'ab-results', 1);
  await repository.abandon(at(2), at(3), 9);
  // Of the check that says the run did not finish.
  await repository.setCheckRunId('ab-results', 77);
  const stored = records('ab-results', 'ab-results', 2).map((record) => ({
    ...record,
    review: 'approved' as const,
    reviewedBy: 'targus',
    reviewedAt: at(4).toISOString(),
  }));
  const completion = { ...completionOf(stored), firstBuild: true };

  expect(await repository.completeWithResults('ab-results', stored, completion)).toBe(true);
  expect(await repository.completeWithResults('ab-results', [], completion)).toBe(false);

  expect(await repository.findAnyById('ab-results')).toMatchObject({
    status: completion.status,
    abandonedAt: null,
    checkRunId: null,
  });
  expect(await repository.listSnapshots('ab-results')).toEqual(stored);
  expect(await approvals.listForProject(projectId)).toHaveLength(2);
}

/** `abandon` of a builds repository. */
export function describeBuildAbandonContract(name: string, harness: Harness): void {
  describe(`${name} abandon`, () => {
    it('closes the builds that waited too long, oldest first, up to the limit', () =>
      closesTheOldestFirst(harness()));
    it('leaves them open to late results, which end it', () => takesLateResults(harness()));
  });
}
