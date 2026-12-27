import { describe, expect, it } from 'vitest';

import type { Exec } from './exec.adapter.ts';
import { findSimulator } from './find-simulator.adapter.ts';

const phone = { udid: 'AB-1', name: 'iPhone 16', state: 'Booted' };
const pad = { udid: 'AB-2', name: 'My iPad', state: 'Shutdown' };

function listing(...devices: readonly object[]) {
  const calls: (readonly string[])[] = [];
  const text = JSON.stringify({
    devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-26-0': devices },
  });
  const exec: Exec = (file, args) => {
    calls.push([file, ...args]);
    return Promise.resolve({ stdout: Buffer.from(text), stderr: '' });
  };
  return { exec, calls };
}

describe('findSimulator', () => {
  it('looks the UDID up in simctl list, whatever its case', async () => {
    const { exec, calls } = listing(phone, pad);

    expect(await findSimulator('ab-2', exec)).toMatchObject({ udid: 'AB-2', name: 'My iPad' });
    expect(calls).toEqual([['xcrun', 'simctl', 'list', 'devices', '--json']]);
    expect(await findSimulator('NOPE', exec)).toBeNull();
  });

  it('knows which one is `booted`, as simctl does', async () => {
    expect(await findSimulator('booted', listing(pad, phone).exec)).toMatchObject({ udid: 'AB-1' });
  });

  it('does not guess which one is meant when none or several are on', async () => {
    await expect(findSimulator('booted', listing(pad).exec)).rejects.toThrow(
      '--udid booted: no simulator is on: pass the UDID of one',
    );
    const both = listing(phone, { ...pad, state: 'Booted' });
    await expect(findSimulator('booted', both.exec)).rejects.toThrow(
      '--udid booted: 2 simulators are on (iPhone 16, My iPad): pass the UDID of one',
    );
  });
});
