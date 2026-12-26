/** One stored file, by the SHA-256 of its bytes. */
export interface FileRecord {
  readonly hash: string;
  readonly sizeBytes: number;
}

/**
 * The `project_files` table: which files a project uploaded. The file store holds the bytes. Unlike
 * images, nothing is shared: a file another project sent is not uploaded as far as this one can tell.
 */
export interface FileRepository {
  /** The subset of `hashes` the project has not uploaded, in input order. */
  notUploaded(projectId: string, hashes: readonly string[]): Promise<string[]>;
  /** Remember that `projectId` uploaded the file, once its bytes are stored. Idempotent. */
  record(projectId: string, file: FileRecord, at: Date): Promise<void>;
}
