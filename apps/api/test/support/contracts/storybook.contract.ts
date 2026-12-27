import { describe, expect, it } from 'vitest';

import {
  encodeManifest,
  type NewStorybook,
  type StorybookRepository,
} from '../../../src/ports/storybook-repository.ts';
import { isForeignKeyViolation } from '../d1-semantics.ts';
import { imageHash, sha } from '../fixtures.ts';

/** The storybooks table, and how to make a project whose Storybooks it may hold. */
export interface StorybookHarness {
  readonly repository: StorybookRepository;
  readonly seedProject: (key: string) => Promise<string>;
}

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds));

const files = [
  { path: 'index.json', hash: imageHash('1'), size: 1 },
  { path: 'iframe.html', hash: imageHash('2'), size: 2 },
];

function newStorybook(
  id: string,
  projectId: string,
  overrides: Partial<NewStorybook> = {},
): NewStorybook {
  return {
    id,
    projectId,
    sha: sha('a'),
    branch: 'main',
    prNumber: null,
    storybookVersion: '10.0.0',
    manifest: encodeManifest(files),
    manifestHash: imageHash('f'),
    fileCount: 2,
    totalBytes: 3,
    createdAt: at(0),
    ...overrides,
  };
}

async function opensAndFinds({ repository, seedProject }: StorybookHarness): Promise<void> {
  const projectId = await seedProject('sb-open');

  const opened = await repository.open(newStorybook('sb-open', projectId));

  expect(opened).toEqual({
    id: 'sb-open',
    projectId,
    sha: sha('a'),
    branch: 'main',
    prNumber: null,
    storybookVersion: '10.0.0',
    status: 'uploading',
    createdAt: at(0),
    readyAt: null,
  });
  const [index, iframe] = files;
  expect(await repository.findById('sb-open')).toEqual({ ...opened, files: [iframe, index] });
  expect(await repository.findById('sb-none')).toBeNull();
}

async function republishes({ repository, seedProject }: StorybookHarness): Promise<void> {
  const projectId = await seedProject('sb-again');
  const other = await seedProject('sb-other');
  await repository.open(newStorybook('sb-again', projectId));
  await repository.markReady('sb-again', at(1));

  const again = await repository.open(
    newStorybook('sb-again-2', projectId, { storybookVersion: '10.1.0', createdAt: at(9) }),
  );
  const elsewhere = await repository.open(newStorybook('sb-again-3', other));
  const changed = await repository.open(
    newStorybook('sb-again-4', projectId, { manifestHash: imageHash('e') }),
  );
  const nextCommit = await repository.open(
    newStorybook('sb-again-5', projectId, { sha: sha('b') }),
  );
  const branched = await repository.open(newStorybook('sb-again-6', projectId, { branch: 'pr' }));

  expect(again).toMatchObject({
    id: 'sb-again',
    status: 'ready',
    readyAt: at(1),
    branch: 'main',
    storybookVersion: '10.1.0',
    createdAt: at(9),
  });
  expect(await repository.findById('sb-again')).toMatchObject(again);
  expect(await repository.findById('sb-again-2')).toBeNull();
  expect([elsewhere.id, changed.id, nextCommit.id, branched.id]).toEqual([
    'sb-again-3',
    'sb-again-4',
    'sb-again-5',
    'sb-again-6',
  ]);
}

async function marksReadyOnce({ repository, seedProject }: StorybookHarness): Promise<void> {
  const projectId = await seedProject('sb-ready');
  await repository.open(newStorybook('sb-ready', projectId));

  await repository.markReady('sb-ready', at(5));
  await repository.markReady('sb-ready', at(6));

  expect(await repository.findById('sb-ready')).toMatchObject({ status: 'ready', readyAt: at(5) });
}

async function findsTheNewestReady({ repository, seedProject }: StorybookHarness): Promise<void> {
  const projectId = await seedProject('sb-new');
  const other = await seedProject('sb-new-other');
  const open = (id: string, overrides: Partial<NewStorybook>) =>
    repository.open(
      newStorybook(id, projectId, { manifestHash: imageHash(id.slice(-1)), ...overrides }),
    );
  await open('sb-new-1', { createdAt: at(1) });
  await open('sb-new-2', { createdAt: at(3) });
  await open('sb-new-3', { createdAt: at(3) });
  await open('sb-new-4', { createdAt: at(9) });
  await open('sb-new-5', { createdAt: at(8), sha: sha('b'), branch: 'pr' });
  await repository.open(newStorybook('sb-new-6', other, { createdAt: at(9) }));
  for (const id of ['1', '2', '3', '5', '6']) await repository.markReady(`sb-new-${id}`, at(10));

  const find = async (selector: Parameters<StorybookRepository['findReady']>[1]) =>
    (await repository.findReady(projectId, selector))?.id;

  // The fourth is not ready, and the second and third are as old as each other.
  expect(await find({ sha: sha('a') })).toBe('sb-new-3');
  expect(await find({ branch: 'main', pullRequests: true })).toBe('sb-new-3');
  expect(await find({ sha: sha('b') })).toBe('sb-new-5');
  expect(await find({ branch: 'pr', pullRequests: true })).toBe('sb-new-5');
  expect(await find({ sha: sha('c') })).toBeUndefined();
  expect(await find({ branch: 'none', pullRequests: true })).toBeUndefined();
}

/** The branch keeps a Storybook it published, whatever a pull request publishes after it. */
async function staysTheBranches({ repository, seedProject }: StorybookHarness): Promise<void> {
  const projectId = await seedProject('sb-pr');
  const publish = (id: string, prNumber: number | null, seconds: number) =>
    repository.open(
      newStorybook(id, projectId, { sha: sha(id.slice(-1)), prNumber, createdAt: at(seconds) }),
    );
  const find = async (pullRequests: boolean) =>
    (await repository.findReady(projectId, { branch: 'main', pullRequests }))?.id;
  await publish('sb-pr-1', null, 1);
  await publish('sb-pr-2', 5, 2);
  for (const id of ['1', '2']) await repository.markReady(`sb-pr-${id}`, at(3));

  // A fork's `main` is not the default branch.
  expect([await find(false), await find(true)]).toEqual(['sb-pr-1', 'sb-pr-2']);
  // A pull request from the project's own `main`, then a push of what a pull request had.
  expect(await publish('sb-pr-1', 9, 4)).toMatchObject({ prNumber: null });
  expect(await find(false)).toBe('sb-pr-1');
  expect(await publish('sb-pr-2', 6, 5)).toMatchObject({ prNumber: 6 });
  expect(await publish('sb-pr-2', null, 6)).toMatchObject({ prNumber: null });
  expect(await find(false)).toBe('sb-pr-2');
}

/** Long before what any other suite publishes: `deleteOlderThan` looks at every project. */
const onDay = (day: number) => new Date(Date.UTC(1998, 0, day));

async function deletesOldOnes({ repository, seedProject }: StorybookHarness): Promise<void> {
  const projectId = await seedProject('sb-old');
  const other = await seedProject('sb-old-other');
  const untouched = await seedProject('sb-old-none');
  let count = 0;
  const publish = async (
    id: string,
    project: string,
    day: number,
    line: Partial<Pick<NewStorybook, 'branch' | 'prNumber'>> = {},
  ) => {
    count += 1;
    const manifestHash = String(count).padStart(64, '0');
    const createdAt = onDay(day);
    await repository.open(newStorybook(id, project, { manifestHash, createdAt, ...line }));
  };
  await publish('sb-old-1', projectId, 1);
  await publish('sb-old-2', projectId, 2);
  await publish('sb-old-3', projectId, 2);
  await publish('sb-old-uploading', projectId, 3);
  await publish('sb-old-branch', projectId, 4, { branch: 'pr' });
  await publish('sb-old-recent', projectId, 9, { branch: 'pr' });
  await publish('sb-old-fork', projectId, 5, { prNumber: 5 });
  await publish('sb-old-replaced', other, 1);
  await publish('sb-old-main', other, 9);
  await publish('sb-old-only', untouched, 1);
  for (const id of ['1', '2', '3', 'branch', 'fork', 'recent', 'replaced', 'main', 'only']) {
    await repository.markReady(`sb-old-${id}`, onDay(9));
  }

  const lost = await repository.deleteOlderThan(onDay(9));

  expect([...lost].sort()).toEqual([projectId, other].sort());
  const kept: string[] = [];
  const ids = ['1', '2', '3', 'uploading', 'branch', 'fork', 'recent', 'replaced', 'main', 'only'];
  for (const id of ids) {
    if ((await repository.findById(`sb-old-${id}`)) !== null) kept.push(id);
  }
  expect(kept).toEqual(['3', 'recent', 'main', 'only']);
  expect(await repository.deleteOlderThan(onDay(9))).toEqual([]);
}

async function needsAProject({ repository }: StorybookHarness): Promise<void> {
  await expect(repository.open(newStorybook('sb-orphan', 'sb-nobody'))).rejects.toSatisfy(
    isForeignKeyViolation,
  );
}

/** The contract of `StorybookRepository`, for every database and the in-memory double. */
export function describeStorybookContract(name: string, harness: () => StorybookHarness): void {
  describe(`${name} storybooks`, () => {
    it('opens a Storybook and finds it with its files, ordered by path', () =>
      opensAndFinds(harness()));
    it('returns the same Storybook for the same files, commit, branch and project only', () =>
      republishes(harness()));
    it('keeps the time a Storybook first became ready', () => marksReadyOnce(harness()));
    it('finds the newest ready Storybook of a commit or a branch', () =>
      findsTheNewestReady(harness()));
    it('keeps the Storybook of a branch apart from one of a pull request', () =>
      staysTheBranches(harness()));
    it('deletes old ones, but for the newest ready one of each default branch', () =>
      deletesOldOnes(harness()));
    it('rejects a Storybook of a project that does not exist', () => needsAProject(harness()));
  });
}
