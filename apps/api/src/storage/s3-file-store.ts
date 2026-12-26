import type { S3Config } from '../config.ts';
import { fileKey, type FileStore } from '../ports/file-store.ts';
import { S3Bucket, type S3Fetch } from './s3-bucket.ts';

/** `FileStore` over any S3-compatible bucket (see `S3Bucket`). */
export class S3FileStore implements FileStore {
  private readonly bucket: S3Bucket;

  constructor(config: S3Config, send: S3Fetch) {
    this.bucket = new S3Bucket(config, send);
  }

  async put(projectId: string, hash: string, bytes: Uint8Array): Promise<void> {
    await this.bucket.request('PUT', fileKey(projectId, hash), {
      body: bytes.slice(),
      // What a file is, only its path in a Storybook says; the route that serves it decides.
      headers: { 'content-type': 'application/octet-stream' },
    });
  }

  async get(projectId: string, hash: string): Promise<ReadableStream<Uint8Array> | null> {
    const response = await this.bucket.request('GET', fileKey(projectId, hash));
    return response?.body ?? null;
  }

  delete(projectId: string, hashes: readonly string[]): Promise<void> {
    return this.bucket.deleteAll(hashes.map((hash) => fileKey(projectId, hash)));
  }
}
