import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { release, tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { systemVersion } from './system-version.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-system-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('systemVersion', () => {
  it('is the distribution on Linux', async () => {
    const file = path.join(dir, 'os-release');
    await writeFile(file, 'NAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\nID_LIKE=debian\n');

    expect(await systemVersion('Linux', file)).toBe('ubuntu 24.04');
  });

  it('is what the system says elsewhere, or on a Linux without that file', async () => {
    expect(await systemVersion('Darwin')).toBe(release());
    expect(await systemVersion('Linux', path.join(dir, 'none'))).toBe(release());
  });
});
