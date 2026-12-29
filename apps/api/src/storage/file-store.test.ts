import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { describeFileStoreContract } from '../../test/support/contracts/file.contract.ts';
import { imageHash } from '../../test/support/fixtures.ts';
import { createInMemoryFiles } from '../../test/support/in-memory-storybooks.ts';
import { createInMemoryProjects } from '../../test/support/in-memory.ts';
import { createS3Fake } from '../../test/support/s3-fake.ts';
import type { S3Config } from '../config.ts';
import { R2FileStore } from './r2-file-store.ts';
import { S3FileStore } from './s3-file-store.ts';

const config: S3Config = {
  endpoint: 'http://localhost:9000',
  region: 'us-east-1',
  bucket: 'targus',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  forcePathStyle: true,
};
const bytes = new TextEncoder().encode('<script>alert(1)</script>');

describeFileStoreContract('R2FileStore (local R2)', () => new R2FileStore(env.IMAGES));
describeFileStoreContract(
  'S3FileStore (in-memory S3 behind fetch)',
  () => new S3FileStore(config, createS3Fake().fetch),
);
describeFileStoreContract('in-memory files double', () =>
  createInMemoryFiles(createInMemoryProjects()),
);

describe('stored files', () => {
  it('have the same key in R2 and S3, and no type a browser would run', async () => {
    const s3 = createS3Fake();
    await new R2FileStore(env.IMAGES).put('project-1', imageHash('a'), bytes);
    await new S3FileStore(config, s3.fetch).put('project-1', imageHash('a'), bytes);

    const key = `files/project-1/${imageHash('a')}`;
    const object = await env.IMAGES.head(key);
    const stored = s3.objects.get(`http://localhost:9000/targus/${key}`);
    expect(object?.httpMetadata?.contentType).toBe('application/octet-stream');
    expect(stored?.headers.get('content-type')).toBe('application/octet-stream');
  });
});
