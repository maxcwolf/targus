import type { FileRecord, FileRepository } from '../../src/ports/file-repository.ts';
import { fileKey, type FileStore } from '../../src/ports/file-store.ts';
import type { ProjectRepository } from '../../src/ports/project-repository.ts';
import {
  decodeManifest,
  type StorybookRecord,
  type StorybookRepository,
  type StorybookSelector,
} from '../../src/ports/storybook-repository.ts';
import { compareText, foreignKeyViolation } from './d1-semantics.ts';
import type { InMemoryBuilds } from './in-memory-builds.ts';
import type { InMemoryImages } from './in-memory-images.ts';

// Doubles of the file store and of the `project_files` and `storybooks` tables, for service unit
// tests. Each runs the same contract suite as its adapters.

type Projects = Pick<ProjectRepository, 'findById'>;

export interface InMemoryFiles extends FileRepository, FileStore {
  /** The stored bytes, by object key. */
  readonly bytes: Map<string, Uint8Array>;
}

/** What keeps a file from `forgetUnused`: the doubles of the tables that name files. */
export interface FileUsers {
  readonly storybooks: Pick<InMemoryStorybooks, 'rows'>;
  readonly builds: Pick<InMemoryBuilds, 'builds'>;
  readonly images: Pick<InMemoryImages, 'thumbnails'>;
}

/** The object keys of the files that the Storybooks, builds and images of a project name. */
const keysNamed = (users: FileUsers, projectId: string): ReadonlySet<string> => {
  const { storybooks, builds, images } = users;
  const manifests = storybooks.rows.filter(({ record }) => record.projectId === projectId);
  const files = manifests.flatMap(({ manifest }) => decodeManifest(manifest));
  const documents = builds.builds
    .filter((build) => build.projectId === projectId)
    .flatMap(({ storiesHash, modulesHash }) => [storiesHash, modulesHash]);
  const thumbnails = images.thumbnails.get(projectId)?.values() ?? [];
  const hashes = [...files.map((file) => file.hash), ...documents, ...thumbnails];
  return new Set(hashes.map((hash) => fileKey(projectId, String(hash))));
};

interface StoredFile extends FileRecord {
  readonly projectId: string;
  readonly at: Date;
}

/** The metadata table and the file store in one, as `createInMemoryImages` is for images. */
export function createInMemoryFiles(projects: Projects, users?: FileUsers): InMemoryFiles {
  const records = new Map<string, StoredFile>();
  const bytes = new Map<string, Uint8Array>();
  return {
    bytes,
    notUploaded: (projectId, hashes) =>
      Promise.resolve(hashes.filter((hash) => !records.has(fileKey(projectId, hash)))),
    async record(projectId, file, at) {
      if ((await projects.findById(projectId)) === null) {
        return foreignKeyViolation('project_files.project_id');
      }
      records.set(fileKey(projectId, file.hash), { ...file, projectId, at });
    },
    forgetUnused(projectId, before, limit) {
      const named = users === undefined ? new Set() : keysNamed(users, projectId);
      const unused = [...records]
        .filter(
          ([key, file]) => file.projectId === projectId && file.at < before && !named.has(key),
        )
        .slice(0, limit);
      for (const [key] of unused) records.delete(key);
      return Promise.resolve(unused.map(([, file]) => file.hash));
    },
    put(projectId, hash, value) {
      bytes.set(fileKey(projectId, hash), value.slice());
      return Promise.resolve();
    },
    get: (projectId, hash) =>
      Promise.resolve(new Response(bytes.get(fileKey(projectId, hash))?.slice() ?? null).body),
    delete(projectId, hashes) {
      for (const hash of hashes) bytes.delete(fileKey(projectId, hash));
      return Promise.resolve();
    },
  };
}

interface StorybookRow {
  readonly record: StorybookRecord;
  readonly manifest: string;
  readonly manifestHash: string;
}

export interface InMemoryStorybooks extends StorybookRepository {
  readonly rows: readonly StorybookRow[];
}

function newestReady(
  records: readonly StorybookRecord[],
  projectId: string,
  selector: StorybookSelector,
): StorybookRecord | null {
  const [newest] = records
    .filter((record) => record.projectId === projectId && record.status === 'ready')
    .filter((record) =>
      'sha' in selector
        ? record.sha === selector.sha
        : record.branch === selector.branch && (selector.pullRequests || record.prNumber === null),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || compareText(b.id, a.id));
  return newest ?? null;
}

/** What makes two publishes the same Storybook. */
function publishKey(
  { projectId, sha, branch }: Pick<StorybookRecord, 'projectId' | 'sha' | 'branch'>,
  manifestHash: string,
): string {
  return JSON.stringify([projectId, sha, branch, manifestHash]);
}

/** `record`, published again: one without a pull request stays the branch's own. */
const republish = (
  record: StorybookRecord,
  again: Pick<StorybookRecord, 'prNumber' | 'storybookVersion' | 'createdAt'>,
): StorybookRecord => ({
  ...record,
  ...again,
  prNumber: record.prNumber === null ? null : again.prNumber,
});

/** Takes the old rows out of `rows`, but for the newest ready one of each default branch. */
async function deleteOlderThan(
  projects: Projects,
  rows: StorybookRow[],
  before: Date,
): Promise<string[]> {
  const records = rows.map((row) => row.record);
  const old = records.filter((record) => record.createdAt < before);
  const lost = new Set<string>();
  for (const { id, projectId } of old) {
    const branch = (await projects.findById(projectId))?.defaultBranch ?? '';
    if (newestReady(records, projectId, { branch, pullRequests: false })?.id === id) continue;
    rows.splice(
      rows.findIndex((row) => row.record.id === id),
      1,
    );
    lost.add(projectId);
  }
  return [...lost];
}

export function createInMemoryStorybooks(projects: Projects): InMemoryStorybooks {
  const rows: StorybookRow[] = [];
  const replace = (id: string, change: (row: StorybookRow) => StorybookRow) => {
    const index = rows.findIndex((row) => row.record.id === id);
    const row = rows[index];
    if (row !== undefined) rows[index] = change(row);
  };
  return {
    rows,
    deleteOlderThan: (before) => deleteOlderThan(projects, rows, before),
    async open({ manifest, manifestHash, ...storybook }) {
      const { id, projectId, sha, branch, prNumber, storybookVersion, createdAt } = storybook;
      if ((await projects.findById(projectId)) === null) {
        return foreignKeyViolation('storybooks.project_id');
      }
      const republished = { prNumber, storybookVersion, createdAt };
      const key = publishKey({ projectId, sha, branch }, manifestHash);
      const existing = rows.find((row) => publishKey(row.record, row.manifestHash) === key);
      const record: StorybookRecord =
        existing === undefined
          ? { id, projectId, sha, branch, ...republished, status: 'uploading', readyAt: null }
          : republish(existing.record, republished);
      if (existing === undefined) rows.push({ record, manifest, manifestHash });
      else replace(record.id, (row) => ({ ...row, record }));
      return record;
    },
    markReady(id, at) {
      replace(id, (row) =>
        row.record.status === 'ready'
          ? row
          : { ...row, record: { ...row.record, status: 'ready', readyAt: at } },
      );
      return Promise.resolve();
    },
    findById(id) {
      const row = rows.find(({ record }) => record.id === id);
      const files = row === undefined ? [] : decodeManifest(row.manifest);
      return Promise.resolve(row === undefined ? null : { ...row.record, files });
    },
    findReady: (projectId, selector) =>
      Promise.resolve(
        newestReady(
          rows.map((row) => row.record),
          projectId,
          selector,
        ),
      ),
  };
}
