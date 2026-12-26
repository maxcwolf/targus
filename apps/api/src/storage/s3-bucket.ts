import { AwsClient } from 'aws4fetch';

import type { S3Config } from '../config.ts';

/** Sends a signed request. Injected so tests never reach the network. */
export type S3Fetch = (request: Request) => Promise<Response>;

/** The URL of `key`: `endpoint/bucket/key` (path style) or `bucket.endpoint/key`. */
export function s3ObjectUrl(config: S3Config, key: string): URL {
  const url = new URL(config.endpoint);
  const base = url.pathname.replace(/\/+$/, '');
  if (config.forcePathStyle) {
    url.pathname = `${base}/${config.bucket}/${key}`;
  } else {
    url.hostname = `${config.bucket}.${url.hostname}`;
    url.pathname = `${base}/${key}`;
  }
  return url;
}

/**
 * One bucket of an S3-compatible service (AWS S3, MinIO, R2's S3 API), with requests signed by
 * aws4fetch (SigV4). The image store and the file store are both written on it.
 */
export class S3Bucket {
  private readonly signer: AwsClient;

  constructor(
    private readonly config: S3Config,
    private readonly send: S3Fetch,
  ) {
    this.signer = new AwsClient({
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      region: config.region,
      service: 's3',
    });
  }

  /**
   * A signed request for `key`: the response on 2xx, null when a read (GET, HEAD) finds nothing,
   * and a throw otherwise. A 404 on a PUT is thrown: it means the bucket is not there, and
   * answering null would report an upload that stored nothing.
   */
  async request(
    method: 'GET' | 'HEAD' | 'PUT',
    key: string,
    init: { body?: Uint8Array; headers?: Record<string, string> } = {},
  ): Promise<Response | null> {
    const signed = await this.signer.sign(s3ObjectUrl(this.config, key).toString(), {
      method,
      ...init,
    });
    const response = await this.send(signed);
    if (response.status === 404 && method !== 'PUT') {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`S3 ${method} ${key} failed with status ${String(response.status)}`);
    }
    return response;
  }
}
