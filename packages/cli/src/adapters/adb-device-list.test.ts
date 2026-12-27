import { describe, expect, it } from 'vitest';

import { chooseAndroidDevice, parseAdbDevices, parseAvdName } from './adb-device-list.ts';
import { ExecError, type Exec } from './exec.adapter.ts';

const header = 'List of devices attached';
const phone = 'emulator-5554          device product:sdk_gphone64_x86_64 transport_id:1';
const tablet = 'emulator-5556          device product:sdk_gtablet_x86_64 transport_id:2';
const real = 'R5CT1234ABC            device usb:1-1 product:o1s model:SM_G991B transport_id:3';

const avds: Readonly<Record<string, string>> = {
  'emulator-5554': 'Pixel_7\r\nOK\r\n',
  'emulator-5556': 'Pixel_Tablet\r\nOK\r\n',
};

/** A machine where `adb devices` prints `lines`, with these emulators to start. */
function machine(lines: readonly string[], installed: readonly string[] = []): Exec {
  return (file, args) => {
    const answer = (text: string) => Promise.resolve({ stdout: Buffer.from(text), stderr: '' });
    if (file === 'emulator') {
      if (installed.length === 0) return Promise.reject(new ExecError('not found', ''));
      return answer(`INFO    | Storing crashdata in: /tmp/x\n${installed.join('\n')}\n`);
    }
    if (file !== 'adb') return Promise.reject(new ExecError('not found', ''));
    if (args[0] === 'devices') return answer([header, ...lines, ''].join('\n'));
    return answer(args[2] === 'emu' ? (avds[args[1] ?? ''] ?? 'KO: unknown') : '1.0');
  };
}

describe('parseAdbDevices', () => {
  it('reads the state of each, past what a daemon says that starts', () => {
    const output = [
      '* daemon not running; starting now at tcp:5037',
      '* daemon started successfully',
      ...[header, phone, 'emulator-5558\toffline transport_id:4', real],
      'R5CT0000000\tunauthorized usb:1-2 transport_id:5',
      '0123456789\tno permissions (user in plugdev group); see [http://example.org]',
      '',
    ].join('\r\n');

    expect(parseAdbDevices(output)).toEqual([
      { serial: 'emulator-5554', state: 'device' },
      { serial: 'emulator-5558', state: 'offline' },
      { serial: 'R5CT1234ABC', state: 'device' },
      { serial: 'R5CT0000000', state: 'unauthorized' },
      { serial: '0123456789', state: 'no permissions' },
    ]);
    expect(parseAdbDevices(`${header}\n\n`)).toEqual([]);
  });
});

describe('parseAvdName', () => {
  it('takes the name before OK, and nothing else for one', () => {
    expect(parseAvdName('Pixel_7\r\nOK\r\n')).toBe('Pixel_7');
    expect(parseAvdName('KO: unknown command')).toBeNull();
    expect(parseAvdName('')).toBeNull();
  });
});

describe('chooseAndroidDevice', () => {
  it('takes the only emulator, whatever phones are there', async () => {
    expect(await chooseAndroidDevice(undefined, machine([real, phone]))).toBe('emulator-5554');
  });

  it('takes the one that is named, by its AVD or its serial', async () => {
    const exec = machine([phone, tablet, real]);
    expect(await chooseAndroidDevice('Pixel_Tablet', exec)).toBe('emulator-5556');
    expect(await chooseAndroidDevice('pixel tablet', exec)).toBe('emulator-5556');
    expect(await chooseAndroidDevice('emulator-5554', exec)).toBe('emulator-5554');
    expect(await chooseAndroidDevice('R5CT1234ABC', exec)).toBe('R5CT1234ABC');
  });
});

describe('chooseAndroidDevice, when it cannot', () => {
  it.each<[string, string | undefined, Exec, string]>([
    ['none runs', undefined, machine([]), 'no Android emulator is running: start one from'],
    [
      'none runs, and names those there are',
      undefined,
      machine([], ['Pixel_7', 'Pixel_9']),
      '"emulator -avd <name>" (you have Pixel_7, Pixel_9)',
    ],
    ['only a phone is there', undefined, machine([real]), 'captured only if --device names it'],
    [
      'several run',
      undefined,
      machine([phone, tablet]),
      '2 emulators are running (Pixel_7, Pixel_Tablet): pass --device <name>',
    ],
    [
      'it is offline',
      undefined,
      machine(['emulator-5554 offline']),
      'emulator-5554 is offline: restart the emulator',
    ],
    [
      'the named one is not allowed yet',
      'R5CT0',
      machine(['R5CT0 unauthorized']),
      'R5CT0 is unauthorized: accept the debugging prompt',
    ],
    [
      'the named one does not run',
      'Pixel 9',
      machine([phone], ['Pixel_7', 'Pixel_9']),
      'no emulator called "Pixel 9" is running (running: Pixel_7): start it with "emulator -avd Pixel_9"',
    ],
    [
      'nobody knows the named one',
      'Nexus',
      machine([]),
      'no emulator called "Nexus" is running (running: none): start it from Android Studio',
    ],
  ])('says what to do when %s', async (_what, wanted, exec, message) => {
    await expect(chooseAndroidDevice(wanted, exec)).rejects.toThrow(message);
  });
});
