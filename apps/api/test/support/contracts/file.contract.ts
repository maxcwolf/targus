import { describe, expect, it } from 'vitest';

import type { FileRepository } from '../../../src/ports/file-repository.ts';
import type { ImageRepository } from '../../../src/ports/image-repository.ts';
import type { FileStore } from '../../../src/ports/file-store.ts';
import type { ApiBuildRepository } from '../../../src/ports/build-repository.ts';
import {
  encodeManifest,
  type StorybookRepository,
} from '../../../src/ports/storybook-repository.ts';
import { isForeignKeyViolation } from '../d1-semantics.ts';
import { newBuild, sha } from '../fixtures.ts';

const at = new Date('2026-01-01T00:00:00.000Z');

/** A distinct 64-character hash per tag. */
const tagged = (tag: string): string => tag.padEnd(64, '0');

/** The files table, and how to make a project whose files it may record. */
export interface FileHarness {
  readonly repository: FileRepository;
  readonly storybooks: StorybookRepository;
  readonly builds: ApiBuildRepository;
  readonly images: Pick<ImageRepository, 'recordUpload' | 'setThumbnail'>;
  readonly seedProject: (key: string) => Promise<string>;
}

async function remembersPerProject({ repository, seedProject }: FileHarness): Promise<void> {
  const [owner, stranger] = [await seedProject('fc-owner'), await seedProject('fc-stranger')];
  const [first, second] = [tagged('fc-1'), tagged('fc-2')];

  await repository.record(owner, { hash: first, sizeBytes: 3 }, at);
  await repository.record(owner, { hash: first, sizeBytes: 3 }, new Date(at.getTime() + 1));

  expect(await repository.notUploaded(owner, [second, first])).toEqual([second]);
  expect(await repository.notUploaded(stranger, [second, first])).toEqual([second, first]);
  expect(await repository.notUploaded(owner, [])).toEqual([]);
}

async function answersForMany({ repository, seedProject }: FileHarness): Promise<void> {
  const project = await seedProject('fc-many');
  const hashes = Array.from({ length: 2000 }, (_, index) => tagged(`fc-many-${String(index)}-`));
  await repository.record(project, { hash: tagged('fc-many-7-'), sizeBytes: 0 }, at);

  const missing = await repository.notUploaded(project, hashes);

  expect(missing).toEqual(hashes.filter((_, index) => index !== 7));
}

async function needsAProject({ repository }: FileHarness): Promise<void> {
  const file = { hash: tagged('fc-orphan'), sizeBytes: 1 };
  await expect(repository.record('fc-nobody', file, at)).rejects.toSatisfy(isForeignKeyViolation);
}

async function forgetsUnused(harness: FileHarness): Promise<void> {
  const { repository, storybooks, builds, images, seedProject } = harness;
  const [projectId, other] = [await seedProject('fc-old'), await seedProject('fc-old-other')];
  const [shown, stories] = [tagged('fc-shown'), tagged('fc-stories')];
  const [modules, again] = [tagged('fc-modules'), tagged('fc-again')];
  const thumbnail = tagged('fc-thumbnail');
  const named = [shown, stories, modules, thumbnail, again];
  const unused = ['fc-u1', 'fc-u2', 'fc-u3'].map(tagged);
  const later = new Date(at.getTime() + 1000);
  for (const hash of [...named, ...unused]) {
    await repository.record(projectId, { hash, sizeBytes: 1 }, at);
    await repository.record(other, { hash, sizeBytes: 1 }, at);
  }
  await repository.record(projectId, { hash: again, sizeBytes: 1 }, later);
  const manifest = encodeManifest([{ path: 'index.html', hash: shown, size: 1 }]);
  await storybooks.open({
    id: 'fc-storybook',
    projectId,
    sha: sha('a'),
    branch: 'main',
    prNumber: null,
    storybookVersion: null,
    manifest,
    manifestHash: tagged('fc-manifest'),
    fileCount: 1,
    totalBytes: 1,
    createdAt: at,
  });
  await builds.create(newBuild('fc-build', projectId));
  await builds.create(newBuild('fc-build-2', projectId));
  await builds.setStoriesHash('fc-build', stories);
  await builds.setModulesHash('fc-build-2', modules);
  await images.recordUpload(projectId, tagged('fc-image'), at);
  await images.setThumbnail(projectId, tagged('fc-image'), thumbnail);

  expect(await repository.forgetUnused(projectId, at, 10)).toEqual([]);
  const first = await repository.forgetUnused(projectId, later, 2);
  const rest = await repository.forgetUnused(projectId, later, 2);

  expect([first.length, rest.length]).toEqual([2, 1]);
  expect([...first, ...rest].sort()).toEqual(unused);
  expect(await repository.notUploaded(projectId, [...named, ...unused])).toEqual(unused);
  expect(await repository.notUploaded(other, unused)).toEqual([]);
}

/** The contract of `FileRepository`, for every database and the in-memory double. */
export function describeFileContract(name: string, harness: () => FileHarness): void {
  describe(`${name} project files`, () => {
    it('remembers uploads per project, once, and answers in input order', () =>
      remembersPerProject(harness()));
    it('answers for as many files as a Storybook may have', () => answersForMany(harness()));
    it('forgets old files that no Storybook, build or image of the project names', () =>
      forgetsUnused(harness()));
    it('rejects a file of a project that does not exist', () => needsAProject(harness()));
  });
}

async function read(store: FileStore, projectId: string, hash: string): Promise<string | null> {
  const stream = await store.get(projectId, hash);
  return stream === null ? null : new Response(stream).text();
}

async function keepsProjectsApart(store: FileStore): Promise<void> {
  const hash = tagged('fs-1');
  await store.put('fs-owner', hash, new TextEncoder().encode('hello'));

  expect(await read(store, 'fs-owner', hash)).toBe('hello');
  expect(await read(store, 'fs-stranger', hash)).toBeNull();
  expect(await read(store, 'fs-owner', tagged('fs-none'))).toBeNull();
}

async function putsTwice(store: FileStore): Promise<void> {
  const bytes = new TextEncoder().encode('same');
  await store.put('fs-owner', tagged('fs-2'), bytes);
  await store.put('fs-owner', tagged('fs-2'), bytes);
  bytes.fill(0);

  expect(await read(store, 'fs-owner', tagged('fs-2'))).toBe('same');
}

async function deletesOfOneProject(store: FileStore): Promise<void> {
  const [gone, kept] = [tagged('fs-3'), tagged('fs-4')];
  for (const projectId of ['fs-owner', 'fs-stranger']) {
    for (const hash of [gone, kept]) await store.put(projectId, hash, new Uint8Array([49]));
  }

  await store.delete('fs-owner', [gone, tagged('fs-none')]);

  expect(await read(store, 'fs-owner', gone)).toBeNull();
  expect(await read(store, 'fs-owner', kept)).toBe('1');
  expect(await read(store, 'fs-stranger', gone)).toBe('1');
}

/** The contract of `FileStore`, for R2, S3 and the in-memory double. */
export function describeFileStoreContract(name: string, store: () => FileStore): void {
  describe(`${name} file store`, () => {
    it('streams a file back to the project that has it, and to no other', () =>
      keepsProjectsApart(store()));
    it('is idempotent, and keeps its own copy of the bytes', () => putsTwice(store()));
    it('deletes files of one project only', () => deletesOfOneProject(store()));
  });
}
