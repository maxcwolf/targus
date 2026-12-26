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

// Doubles of the file store and of the `project_files` and `storybooks` tables, for service unit
// tests. Each runs the same contract suite as its adapters.

type Projects = Pick<ProjectRepository, 'findById'>;

export interface InMemoryFiles extends FileRepository, FileStore {
  /** The stored bytes, by object key. */
  readonly bytes: Map<string, Uint8Array>;
}

/** The metadata table and the file store in one, as `createInMemoryImages` is for images. */
export function createInMemoryFiles(projects: Projects): InMemoryFiles {
  const records = new Map<string, FileRecord>();
  const bytes = new Map<string, Uint8Array>();
  return {
    bytes,
    notUploaded: (projectId, hashes) =>
      Promise.resolve(hashes.filter((hash) => !records.has(fileKey(projectId, hash)))),
    async record(projectId, file) {
      if ((await projects.findById(projectId)) === null) {
        return foreignKeyViolation('project_files.project_id');
      }
      records.set(fileKey(projectId, file.hash), file);
    },
    put(projectId, hash, value) {
      bytes.set(fileKey(projectId, hash), value.slice());
      return Promise.resolve();
    },
    get: (projectId, hash) =>
      Promise.resolve(new Response(bytes.get(fileKey(projectId, hash))?.slice() ?? null).body),
  };
}

interface StorybookRow {
  readonly record: StorybookRecord;
  readonly manifest: string;
  readonly manifestHash: string;
}

function newestReady(
  records: readonly StorybookRecord[],
  projectId: string,
  selector: StorybookSelector,
): StorybookRecord | null {
  const [newest] = records
    .filter((record) => record.projectId === projectId && record.status === 'ready')
    .filter((record) =>
      'sha' in selector ? record.sha === selector.sha : record.branch === selector.branch,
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

export function createInMemoryStorybooks(projects: Projects): StorybookRepository {
  const rows: StorybookRow[] = [];
  const replace = (id: string, change: (row: StorybookRow) => StorybookRow) => {
    const index = rows.findIndex((row) => row.record.id === id);
    const row = rows[index];
    if (row !== undefined) rows[index] = change(row);
  };
  return {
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
          : { ...existing.record, ...republished };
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
