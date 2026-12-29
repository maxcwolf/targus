import { describe, expect, it } from 'vitest';

import { connectionOwner } from './connection-owner.adapter.ts';
import { ExecError, type Exec } from './exec.adapter.ts';

const phone = '1F0E4E9C-5A3B-4F0C-9D43-6C4A5C0E1B2D';
const pad = 'A2B3C4D5-1111-2222-3333-444455556666';
const command = (udid: string) =>
  `/Users/me/Library/Developer/CoreSimulator/Devices/${udid}/data/Containers/Bundle/` +
  'Application/0F6B3D7E-0000-4000-8000-000000000000/Example.app/Example -targus 1\n';

/** What `lsof -Fpn` prints with our own end, another program on the port, and two simulators. */
const listed = [
  'p101',
  'f23',
  'n127.0.0.1:7007->127.0.0.1:51000',
  'p102',
  'f9',
  'n192.168.1.20:51000->93.184.216.34:443',
  'p201',
  'f12',
  'n127.0.0.1:51000->127.0.0.1:7007',
  'p202',
  'f12',
  'n[::1]:51001->[::1]:7007',
  '',
].join('\n');

const commands: Record<string, string> = {
  '101': 'node targus run\n',
  '201': command(phone),
  '202': command(pad),
};

function exec(lsof: string | ExecError, calls: (readonly string[])[] = []): Exec {
  return (file, args) => {
    calls.push([file, ...args]);
    if (file === 'lsof' && lsof instanceof ExecError) return Promise.reject(lsof);
    const text = file === 'lsof' ? String(lsof) : (commands[args.at(-1) ?? ''] ?? '');
    return Promise.resolve({ stdout: Buffer.from(text), stderr: '' });
  };
}

describe('connectionOwner', () => {
  it('finds the simulator at the other end, over IPv4 and IPv6', async () => {
    const calls: (readonly string[])[] = [];
    const peer = { address: '::ffff:127.0.0.1', port: 51000 };

    expect(await connectionOwner(peer, 7007, exec(listed, calls))).toEqual({
      kind: 'simulator',
      udid: phone,
    });
    expect(calls).toEqual([
      ['lsof', '-nP', '-iTCP:51000', '-sTCP:ESTABLISHED', '-Fpn'],
      ['ps', '-ww', '-o', 'command=', '-p', '201'],
    ]);
    expect(await connectionOwner({ address: '::1', port: 51001 }, 7007, exec(listed))).toEqual({
      kind: 'simulator',
      udid: pad,
    });
  });

  it('tells a program of the Mac from nobody at all', async () => {
    const own = { address: '127.0.0.1', port: 7007 };
    expect(await connectionOwner(own, 51000, exec(listed))).toEqual({
      kind: 'program',
      command: 'node targus run',
    });
    const other = { address: '192.168.1.20', port: 51000 };
    expect(await connectionOwner(other, 7007, exec(listed))).toEqual({ kind: 'unknown' });
  });

  it('takes the exit code 1 of an lsof that found nothing for an answer', async () => {
    const nothing = new ExecError('lsof exited with 1', '');
    const peer = { address: '127.0.0.1', port: 51000 };

    expect(await connectionOwner(peer, 7007, exec(nothing))).toEqual({ kind: 'unknown' });
    const gone: Exec = (file) =>
      file === 'ps'
        ? Promise.reject(new ExecError('ps exited with 1', ''))
        : Promise.resolve({ stdout: Buffer.from(listed), stderr: '' });
    expect(await connectionOwner(peer, 7007, gone)).toEqual({ kind: 'unknown' });
    const broken: Exec = () => Promise.reject(new TypeError('a bug'));
    await expect(connectionOwner(peer, 7007, broken)).rejects.toThrow('a bug');
  });
});
