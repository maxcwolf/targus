import { createHash, createHmac } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { e2eConfig } from '../config.ts';

const Opened = z.object({ storybook: z.object({ id: z.string() }) });
const Completed = z.object({ url: z.url() });

/**
 * The path of a Storybook's files, signed as the Worker signs the links it gives to reviewers
 * (ADR 0052). Signing in here instead would race with the specs that choose who signs in next.
 */
function filesPath(storybookId: string): string {
  const expiry = '4102444800';
  const signature = createHmac('sha256', e2eConfig.sessionSecret)
    .update(`storybook-files:v1:${storybookId}.${expiry}`)
    .digest('hex');
  return `/api/storybook-files/${storybookId}.${expiry}.${signature}/`;
}

/**
 * Publish `files` (text by path) as the Storybook of `sha` on main. Answers with the page that shows
 * it and the path of its files.
 */
export async function publishStorybook(
  request: APIRequestContext,
  token: string,
  sha: string,
  files: Readonly<Record<string, string>>,
): Promise<{ readonly page: string; readonly files: string }> {
  const headers = { Authorization: `Bearer ${token}` };
  const listed = Object.entries(files).map(([path, text]) => ({
    path,
    hash: createHash('sha256').update(text).digest('hex'),
    size: Buffer.byteLength(text),
  }));
  const commit = { sha, branch: 'main', prNumber: null, storybookVersion: null };
  const opened = await request.post('/api/storybooks', {
    headers,
    data: { ...commit, files: listed },
  });
  const { storybook } = Opened.parse(await opened.json());
  for (const { path, hash } of listed) {
    await request.put(`/api/files/${hash}`, { headers, data: Buffer.from(files[path] ?? '') });
  }
  const completed = await request.post(`/api/storybooks/${storybook.id}/complete`, { headers });
  return {
    page: Completed.parse(await completed.json()).url,
    files: filesPath(storybook.id),
  };
}
