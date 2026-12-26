import { fileKey, type FileStore } from '../ports/file-store.ts';
import { deleteFromR2 } from './r2-delete.ts';

/** `FileStore` over the `IMAGES` R2 bucket, which holds the images under another prefix. */
export class R2FileStore implements FileStore {
  constructor(private readonly bucket: R2Bucket) {}

  async put(projectId: string, hash: string, bytes: Uint8Array): Promise<void> {
    await this.bucket.put(fileKey(projectId, hash), bytes, {
      // What a file is, only its path in a Storybook says; the route that serves it decides.
      httpMetadata: { contentType: 'application/octet-stream' },
    });
  }

  async get(projectId: string, hash: string): Promise<ReadableStream<Uint8Array> | null> {
    const object = await this.bucket.get(fileKey(projectId, hash));
    return object?.body ?? null;
  }

  delete(projectId: string, hashes: readonly string[]): Promise<void> {
    const keys = hashes.map((hash) => fileKey(projectId, hash));
    return deleteFromR2(this.bucket, keys);
  }
}
