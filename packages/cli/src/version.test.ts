import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { cliBuild, cliVersion } from './version.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-version-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it('tells two builds of one version apart by their code alone', async () => {
  await writeFile(path.join(dir, 'a.js'), 'one');
  const first = await cliBuild(dir);
  await writeFile(path.join(dir, 'a.js.map'), '{}');
  await writeFile(path.join(dir, 'a.d.ts'), 'export {}');
  const again = await cliBuild(dir);
  await writeFile(path.join(dir, 'a.js'), 'two');

  expect(first).toMatch(/^\d+\.\d+\.\d+\S* \([0-9a-f]{8}\)$/);
  expect(first.startsWith(cliVersion)).toBe(true);
  expect(again).toBe(first);
  expect(await cliBuild(dir)).not.toBe(first);
});
