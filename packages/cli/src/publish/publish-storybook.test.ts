import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { TargusError } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sha256Hex } from '../capture/png.ts';
import { createFakeTargusApi, type FakeTargusApiOptions } from '../run/targus-api.fake.ts';
import { publishStorybook } from './publish-storybook.ts';
import { writeBuiltStorybook } from './storybook-dir.fake.ts';

let parent: string;

beforeEach(async () => {
  parent = await mkdtemp(path.join(tmpdir(), 'targus-publish-'));
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

const commit = { sha: 'a'.repeat(40), branch: 'feature/x', prNumber: 7 };

async function publish(dir: string, server: FakeTargusApiOptions = {}) {
  const api = createFakeTargusApi(server);
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);
  const result = await publishStorybook({
    ...{ dir, ...commit, api, apiUrl: 'https://targus.test', log },
  }).catch((error: unknown) => error);
  return { api, lines, result };
}

describe('publishStorybook', () => {
  it('sends the files the project has not sent, each once, then shows the Storybook', async () => {
    const dir = await writeBuiltStorybook(parent, { 'copy.html': '<p>preview</p>', 'b.js': '1' });
    const sent = sha256Hex(Buffer.from('export {}'));

    const { api, lines, result } = await publish(dir, { sentFiles: [sent] });

    const [opened] = api.callsOf('publishStorybook');
    expect(opened?.request).toMatchObject({ ...commit, storybookVersion: null });
    expect(opened?.request.files).toHaveLength(5);
    expect(opened?.request.files[0]).toEqual({ path: 'assets/iframe-1.js', hash: sent, size: 9 });
    const uploaded = api.callsOf('uploadFile').map((call) => call.hash);
    expect(uploaded).toHaveLength(3);
    expect(new Set(uploaded).size).toBe(3);
    expect(uploaded).not.toContain(sent);
    expect(api.calls.at(-1)).toEqual({ method: 'completeStorybook', storybookId: 'storybook-1' });
    expect(lines).toEqual([
      `publishing the Storybook in ${dir}: 5 files, 3 new`,
      `storybook: ${String(result)}`,
    ]);
  });

  it('sends six files at a time', async () => {
    const extra: Record<string, string> = {};
    for (let index = 0; index < 20; index += 1) extra[`${index}.js`] = `${index}`;
    const dir = await writeBuiltStorybook(parent, extra);
    const api = createFakeTargusApi();
    let [sending, most] = [0, 0];
    const uploadFile: typeof api.uploadFile = async (hash, bytes) => {
      sending += 1;
      most = Math.max(most, sending);
      await delay(5);
      sending -= 1;
      return api.uploadFile(hash, bytes);
    };

    await publishStorybook({
      ...{ dir, ...commit, apiUrl: 'https://targus.test', log: () => undefined },
      api: { ...api, uploadFile },
    });

    expect(most).toBe(6);
    expect(api.callsOf('uploadFile')).toHaveLength(23);
  });

  it('says which Storybook built it, when the build does', async () => {
    const versions: unknown[] = [];
    for (const text of ['{"storybookVersion":"10.6.6"}', '{"storybookVersion":1}', '{']) {
      const { api } = await publish(await writeBuiltStorybook(parent, { 'project.json': text }));
      versions.push(api.callsOf('publishStorybook')[0]?.request.storybookVersion);
    }

    expect(versions).toEqual(['10.6.6', null, null]);
  });
});

describe('publishStorybook and a server that refuses', () => {
  it('has one sentence for a server without the feature', async () => {
    const publishStorybookError = new TargusError(
      'not_found',
      'POST /api/storybooks failed with 404: the publishedStorybook feature is turned off',
    );

    const { result } = await publish(await writeBuiltStorybook(parent), { publishStorybookError });

    expect(result).toMatchObject({
      code: 'not_found',
      message:
        'the targus server at https://targus.test takes no Storybooks: its publishedStorybook ' +
        'feature is off, or it is older than this CLI',
    });
  });

  it('does not show a Storybook when a file could not be sent', async () => {
    const uploadFileError = new TargusError('internal', 'PUT /api/files failed with 500');

    const { api, result } = await publish(await writeBuiltStorybook(parent), { uploadFileError });

    expect(result).toBe(uploadFileError);
    expect(api.callsOf('completeStorybook')).toEqual([]);
  });

  it('passes on any other failure', async () => {
    const publishStorybookError = new TargusError('internal', 'cannot reach it');

    const { api, result } = await publish(await writeBuiltStorybook(parent), {
      publishStorybookError,
    });

    expect(result).toBe(publishStorybookError);
    expect(api.callsOf('completeStorybook')).toEqual([]);
  });
});
