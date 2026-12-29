/**
 * The bytes of the files a project uploaded, under the project and their SHA-256. Every store uses
 * the key `files/<projectId>/<hash>`, so a bucket can be copied to another store as it is, and
 * a project's files can be deleted without looking at any other project.
 */
export interface FileStore {
  put(projectId: string, hash: string, bytes: Uint8Array): Promise<void>;
  /** The bytes as a stream, or null when the project has no such file. */
  get(projectId: string, hash: string): Promise<ReadableStream<Uint8Array> | null>;
  /** Delete files of the project. One it does not have is ignored. */
  delete(projectId: string, hashes: readonly string[]): Promise<void>;
}

/** The object key of a file. Both parts are ours: a generated id and a checked digest. */
export function fileKey(projectId: string, hash: string): string {
  return `files/${projectId}/${hash}`;
}
