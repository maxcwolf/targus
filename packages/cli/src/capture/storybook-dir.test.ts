import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkStorybook, isStorybookUrl } from './storybook-dir.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-storybook-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('isStorybookUrl', () => {
  it('tells URLs from directories', () => {
    expect(isStorybookUrl('http://localhost:6006')).toBe(true);
    expect(isStorybookUrl('HTTPS://sb.example.com')).toBe(true);
    expect(isStorybookUrl('storybook-static')).toBe(false);
    expect(isStorybookUrl('./http/storybook')).toBe(false);
  });
});

describe('checkStorybook', () => {
  it('takes a built Storybook, and any URL without asking it', async () => {
    await writeFile(path.join(dir, 'index.json'), '{}');

    await expect(checkStorybook(dir)).resolves.toBeUndefined();
    await expect(checkStorybook('https://sb.example.com')).resolves.toBeUndefined();
  });

  it('names a directory that is missing, or that holds no Storybook', async () => {
    const missing = path.join(dir, 'storybok-static');

    await expect(checkStorybook(missing)).rejects.toThrow(
      `--storybook ${missing} does not exist: pass the directory \`storybook build\` wrote`,
    );
    await expect(checkStorybook(dir)).rejects.toThrow(`--storybook ${dir} has no index.json`);
  });
});
