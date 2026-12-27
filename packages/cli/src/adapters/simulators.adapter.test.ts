import { describe, expect, it } from 'vitest';

import { ExecError, type Exec } from './exec.adapter.ts';
import {
  describeSimulator,
  ownSimulator,
  readSimulators,
  runtimesOf,
  screenScale,
  type DeviceType,
} from './simulators.adapter.ts';

const type = (name: string, productFamily: string) => ({
  name,
  identifier: `type.${name}`,
  productFamily,
  bundlePath: `/types/${name}.simdevicetype`,
});
const [phone, pad] = [type('iPhone 16', 'iPhone'), type('iPad mini', 'iPad')];
const runtime = (version: string, identifier: string, names: readonly string[]) => ({
  ...{ name: `iOS ${version}`, version, identifier, isAvailable: true },
  supportedDeviceTypes: names.map((name) => ({ name })),
});
const own = (name: string, fields: object = {}) => ({
  ...{ name, udid: `udid of ${name}`, isAvailable: true, state: 'Shutdown' },
  deviceTypeIdentifier: phone.identifier,
  ...fields,
});

const list = {
  devicetypes: [phone, pad],
  runtimes: [
    runtime('9.3', 'ios-9', ['iPhone 16']),
    runtime('26.0', 'ios-26', ['iPhone 16', 'iPad mini']),
    { ...runtime('27.0', 'ios-27', ['iPhone 16']), isAvailable: false },
    { ...runtime('26.0', 'tv', ['iPhone 16']), name: 'tvOS 26.0' },
    runtime('26.2', 'ios-262', ['iPhone 16']),
  ],
  devices: {
    'ios-26': [
      own('targus iPhone 16 (iOS 26.0)'),
      own('targus iPhone 16 (iOS 26.0) #2', { state: 'Booted' }),
      own('targus iPhone 16 (iOS 26.0) #3', { isAvailable: false }),
      own('My iPad', { udid: 'PAD', deviceTypeIdentifier: pad.identifier }),
      own('Odd', { udid: 'ODD', state: 'Booting', deviceTypeIdentifier: 'gone' }),
    ],
  },
};

type Answers = Partial<Record<'list' | 'create' | 'plutil', string | Error>>;

function fakeExec(answers: Answers = {}) {
  const calls: string[][] = [];
  const exec: Exec = (file, args) => {
    calls.push([file, ...args]);
    const key = file === 'plutil' ? file : args[1] === 'create' ? 'create' : 'list';
    const answer =
      answers[key] ?? { list: JSON.stringify(list), create: 'NEW\n', plutil: '2\n' }[key];
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve({ stdout: Buffer.from(answer), stderr: '' });
  };
  return { exec, calls };
}

const asType = (value: object) => value as DeviceType;

describe('readSimulators', () => {
  it('lists the installed iOS versions of a device type, newest first', async () => {
    const all = await readSimulators(fakeExec().exec);

    const names = (of: DeviceType) => runtimesOf(all, of).map(({ name }) => name);
    expect(names(asType(phone))).toEqual(['iOS 26.2', 'iOS 26.0', 'iOS 9.3']);
    expect(names(asType(pad))).toEqual(['iOS 26.0']);
  });

  it('says what to do about a list it cannot read', async () => {
    await expect(readSimulators(fakeExec({ list: 'oops' }).exec)).rejects.toThrow(
      'could not read the output of `xcrun simctl list --json`',
    );
  });
});

describe('describeSimulator', () => {
  it('names the simulator, its system, its scale and its family', async () => {
    const { exec, calls } = fakeExec();

    expect(await describeSimulator('PAD', exec)).toEqual({
      ...{
        name: 'My iPad',
        runtime: 'iOS 26.0',
        deviceType: 'iPad mini',
        pixelRatio: 2,
        isIpad: true,
        isOff: true,
      },
    });
    expect(calls.at(-1)?.slice(-1)).toEqual([
      '/types/iPad mini.simdevicetype/Contents/Resources/capabilities.plist',
    ]);
    expect(await describeSimulator('ODD', exec)).toMatchObject({
      ...{ pixelRatio: null, isIpad: false, isOff: false },
    });
    expect(await describeSimulator('NOPE', exec)).toBeNull();
  });

  it('knows no scale of a type that does not say', async () => {
    const old = new ExecError('plutil failed', 'No value at that key path');

    expect(await screenScale(asType(phone), fakeExec({ plutil: old }).exec)).toBeNull();
    expect(await screenScale(asType(phone), fakeExec({ plutil: '3.000000\n' }).exec)).toBe(3);
  });
});

describe('ownSimulator', () => {
  const chosen = async () => {
    const all = await readSimulators(fakeExec().exec);
    const [, on26] = runtimesOf(all, asType(phone));
    if (on26 === undefined) throw new Error('the list lost iOS 26.0');
    return { type: asType(phone), runtime: on26 };
  };
  const take = async (port: number, count: number, answers: Answers = {}) => {
    const { exec, calls } = fakeExec(answers);
    const lines: string[] = [];
    const request = { chosen: await chosen(), port, count };
    const taken = await ownSimulator(request, exec, (line) => lines.push(line));
    return { taken, lines, created: calls.filter(([, , verb]) => verb === 'create') };
  };

  it('uses the one it made before, and knows whether it is on', async () => {
    const { taken, lines } = await take(7007, 1);

    const name = 'targus iPhone 16 (iOS 26.0)';
    expect(taken).toEqual({ udid: `udid of ${name}`, name, isBooted: false, isNew: false });
    expect((await take(7007, 2)).taken).toMatchObject({ name: `${name} #2`, isBooted: true });
    expect(lines).toEqual([]);
  });

  it('creates one when there is none, or it is of a runtime that was removed', async () => {
    const name = 'targus iPhone 16 (iOS 26.0) #3';
    const { taken, lines, created } = await take(7007, 3);

    expect(taken).toEqual({ udid: 'NEW', name, isBooted: false, isNew: true });
    expect(created).toEqual([['xcrun', 'simctl', 'create', name, 'iPhone 16', 'ios-26']]);
    expect(lines).toEqual([
      `creating simulator "${name}" (first time only, takes a minute or two)`,
    ]);
  });

  it('has others for a run on another port', async () => {
    expect((await take(7100, 2)).taken.name).toBe('targus iPhone 16 (iOS 26.0) port 7100 #2');
  });

  it('says how much disk a simulator needs when it cannot be created', async () => {
    const full = new ExecError('simctl create failed', 'No space left on device\n');

    await expect(take(7100, 1, { create: full })).rejects.toThrow(
      /could not create simulator "targus iPhone 16.*No space left on device\n.*1 to 2 GB of disk/,
    );
    await expect(take(7100, 1, { create: new Error('a bug') })).rejects.toThrow('a bug');
  });
});
