import type { ImageStore } from '@targus/core';

import type { S3Config } from '../config.ts';
import type { ImageRepository } from '../ports/image-repository.ts';
import { S3Bucket, S3RequestError, type S3Fetch } from './s3-bucket.ts';

/** Object key of an image, the same layout as the R2 store, so a bucket can be copied as is. */
function keyFor(hash: string): string {
  return `images/${hash}.png`;
}

/**
 * `ImageStore` over any S3-compatible bucket (see `S3Bucket`). Like `R2ImageStore`, `missing()`
 * asks the `images` table, not the bucket; callers record the metadata row
 * (`ImageRepository.record`) after `put`.
 */
export class S3ImageStore implements ImageStore {
  private readonly bucket: S3Bucket;

  constructor(
    config: S3Config,
    private readonly metadata: Pick<ImageRepository, 'missing'>,
    send: S3Fetch,
  ) {
    this.bucket = new S3Bucket(config, send);
  }

  missing(hashes: readonly string[]): Promise<string[]> {
    return this.metadata.missing(hashes);
  }

  async put(hash: string, bytes: Uint8Array): Promise<void> {
    const key = keyFor(hash);
    if (await this.has(key)) return;
    await this.bucket.request('PUT', key, {
      body: bytes.slice(),
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    });
  }

  /**
   * Whether the object is there. S3 answers 403, not 404, for an object that is not when the key may
   * not list the bucket. That reads as no: writing an image again changes nothing, and a key that
   * may not write either fails on the upload itself.
   */
  private async has(key: string): Promise<boolean> {
    try {
      return (await this.bucket.request('HEAD', key)) !== null;
    } catch (error) {
      if (error instanceof S3RequestError && error.status === 403) return false;
      throw error;
    }
  }

  async get(hash: string): Promise<Uint8Array | null> {
    const response = await this.bucket.request('GET', keyFor(hash));
    if (response === null) return null;
    return new Uint8Array(await response.arrayBuffer());
  }

  delete(hashes: readonly string[]): Promise<void> {
    return this.bucket.deleteAll(hashes.map(keyFor));
  }
}
