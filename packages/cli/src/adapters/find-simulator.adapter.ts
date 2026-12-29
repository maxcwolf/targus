import { TargusError } from '@targus/core';

import { execFileBuffer, type Exec } from './exec.adapter.ts';
import { parseDeviceList, type ListedDevice } from './simctl-device-list.ts';

/** What simctl takes for the UDID of whatever simulator is on. */
const whichIsOn = 'booted';

/**
 * The simulator that `--udid` names; null when simctl does not list it. `booted` is settled here:
 * a connection is matched to its simulator by the UDID itself (ADR 0069).
 */
export async function findSimulator(
  udid: string,
  exec: Exec = execFileBuffer,
): Promise<ListedDevice | null> {
  const { stdout } = await exec('xcrun', ['simctl', 'list', 'devices', '--json']);
  const devices = parseDeviceList(stdout.toString('utf8'));
  const wanted = udid.toLowerCase();
  if (wanted !== whichIsOn) {
    return devices.find((device) => device.udid.toLowerCase() === wanted) ?? null;
  }
  const on = devices.filter(({ state }) => state === 'Booted');
  const [only] = on;
  if (only !== undefined && on.length === 1) return only;
  const why = on.length === 0 ? 'no simulator is on' : `${on.length} simulators are on`;
  const names = on.length === 0 ? '' : ` (${on.map(({ name }) => name).join(', ')})`;
  throw new TargusError('bad_request', `--udid booted: ${why}${names}: pass the UDID of one`);
}
