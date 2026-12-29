import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeCaptureOutput } from '../capture/manifest.ts';
import { fixtureCaptureReport } from '../fixtures/fixture-capture.ts';
import { expandCaptures, forgetCaptures } from './capture-dirs.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-capture-dirs-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function capture(name: string, info: { target?: string; appearance?: 'dark' } = {}) {
  await writeCaptureOutput(path.join(dir, name), fixtureCaptureReport(), {
    ...{ platform: 'ios', udid: 'SIM', appearance: 'light', bundleId: 'co.example' },
    ...{ appPath: null, settleMs: 0, stabilityGapMs: 0 },
    ...info,
  });
}

const expand = (from: string, flags: { buildTarget?: string; deviceName?: string } = {}) =>
  expandCaptures({ kind: 'dir', dir: from, ...flags });

describe('expandCaptures', () => {
  it('is a capture itself, or every capture directly in it', async () => {
    await capture('ios');
    await capture('ios-ipad', { target: 'ipad' });
    await mkdir(path.join(dir, 'logs'));
    const phone = path.join(dir, 'ios');

    expect(await expand(phone, { buildTarget: 'x' })).toEqual([
      { kind: 'dir', dir: phone, buildTarget: 'x' },
    ]);
    expect(await expandCaptures({ kind: 'dir', dir, platform: 'ios' })).toEqual([
      { kind: 'dir', dir: phone, platform: 'ios' },
      { kind: 'dir', dir: path.join(dir, 'ios-ipad'), platform: 'ios' },
    ]);
  });

  it('leaves a directory without any for whoever reads it', async () => {
    expect(await expand(dir)).toEqual([{ kind: 'dir', dir }]);
    expect(await expand('/no/such/dir')).toEqual([{ kind: 'dir', dir: '/no/such/dir' }]);
  });

  it('refuses a capture with others in it: one of them is of an earlier run', async () => {
    await capture('');
    await capture('ios-ipad', { target: 'ipad' });

    await expect(expand(dir)).rejects.toThrow(`${dir} is a capture, and holds others (ios-ipad)`);
  });

  it('publishes a lone capture in it, under what the flags say', async () => {
    await capture('ios');

    expect(await expand(dir, { buildTarget: 'x' })).toEqual([
      { kind: 'dir', dir: path.join(dir, 'ios'), buildTarget: 'x' },
    ]);
  });

  it('refuses two of the same check, and a flag that names only one', async () => {
    await capture('a', { appearance: 'dark' });
    await capture('b', { target: 'dark' });
    const [a, b] = [path.join(dir, 'a'), path.join(dir, 'b')];

    await expect(expand(dir)).rejects.toThrow(
      `${a} and ${b} are captures for the same platform and target`,
    );
    await expect(expand(dir, { buildTarget: 'x' })).rejects.toThrow(/^--target is for one capture/);
    await expect(expand(dir, { deviceName: 'x' })).rejects.toThrow(/^--device-name is for one/);
  });
});

describe('forgetCaptures', () => {
  it('forgets what a run of several devices left, and not the capture of another platform', async () => {
    await capture('ios');
    await capture('ios-ipad', { target: 'ipad' });
    await capture('web', { target: 'web' });
    await capture('iossify', { target: 'other' });

    await forgetCaptures(dir, ['ios']);

    expect((await expand(dir)).map((found) => path.basename(found.dir))).toEqual([
      'iossify',
      'web',
    ]);
  });

  it('has nothing to do in a directory that is not there', async () => {
    await expect(forgetCaptures(path.join(dir, 'none'), ['ios'])).resolves.toBeUndefined();
  });
});
