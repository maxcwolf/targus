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
    newStorybook('sb-again-2', projectId, { prNumber: 7, createdAt: at(9) }),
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
    prNumber: 7,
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
  expect(await find({ branch: 'main' })).toBe('sb-new-3');
  expect(await find({ sha: sha('b') })).toBe('sb-new-5');
  expect(await find({ branch: 'pr' })).toBe('sb-new-5');
  expect(await find({ sha: sha('c') })).toBeUndefined();
  expect(await find({ branch: 'none' })).toBeUndefined();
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
    it('rejects a Storybook of a project that does not exist', () => needsAProject(harness()));
  });
}
