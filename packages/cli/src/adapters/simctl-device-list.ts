import { TargusError } from '@targus/core';
import { z } from 'zod';

/** What a build says of the simulator it was captured on. */
export interface SimulatorInfo {
  readonly name: string;
  /** The system it runs, such as `iOS 26.0`; null when simctl names it in another way. */
  readonly runtime: string | null;
  /** The kind of device, such as `iPhone-17`, whatever it is called; null when simctl does not say. */
  readonly deviceType: string | null;
}

/** One simulator from `xcrun simctl list devices --json`, with the fields targus reads. */
export interface ListedDevice extends SimulatorInfo {
  readonly udid: string;
  /** `Booted`, `Shutdown` or on its way to either; empty when simctl does not say. */
  readonly state: string;
  readonly wasBooted: boolean;
}

const Device = z.object({
  udid: z.string(),
  name: z.string(),
  state: z.string().default(''),
  // simctl leaves these out for a simulator that never booted; Xcode 27 has only the second. Null is
  // read the same way, so that a change in simctl's output cannot fail the whole list.
  lastBootedAt: z.string().nullish(),
  lastUsedAt: z.string().nullish(),
  deviceTypeIdentifier: z.string().nullish(),
});
const DeviceList = z.object({ devices: z.record(z.string(), z.array(z.unknown())) });

const listCommand = 'xcrun simctl list devices --json';

/** How much of the output an error quotes in its headline, and in its debug detail. */
const quoteLength = 60;
const detailLength = 2000;

/**
 * The output could not be read. The headline says why in words and what to try; the raw output
 * and the parser's own message are the cause, which only `TARGUS_DEBUG=1` prints.
 */
function unreadable(reason: string, output: string, detail: string): TargusError {
  const cause = new Error(`${detail}\noutput of ${listCommand}:\n${output.slice(0, detailLength)}`);
  return new TargusError(
    'internal',
    `could not read the simulator list: ${reason}\n` +
      `  run \`${listCommand}\` yourself to see what it prints, and check that \`xcode-select -p\` ` +
      'points at the Xcode you expect',
    { cause },
  );
}

function firstLine(output: string): string {
  const line = output.trimStart().split('\n', 1).join('');
  return line.length > quoteLength ? `${line.slice(0, quoteLength)}...` : line;
}

function parseJson(output: string): unknown {
  try {
    return JSON.parse(output);
  } catch (error) {
    const reason = `its output is not JSON (it starts with "${firstLine(output)}")`;
    throw unreadable(reason, output, String(error));
  }
}

/** `iOS 26.0` for `com.apple.CoreSimulator.SimRuntime.iOS-26-0`. */
function runtimeName(identifier: string): string | null {
  const [, system, version] = /\.SimRuntime\.([A-Za-z]+)-([\d-]+)$/.exec(identifier) ?? [];
  if (system === undefined || version === undefined) return null;
  return `${system} ${version.replaceAll('-', '.')}`;
}

function devicesOf(runtime: string, entries: readonly unknown[], output: string): ListedDevice[] {
  return entries.map((entry) => {
    const parsed = Device.safeParse(entry);
    if (parsed.success) {
      const { deviceTypeIdentifier, lastBootedAt, lastUsedAt, ...device } = parsed.data;
      // `com.apple.CoreSimulator.SimDeviceType.iPhone-17`
      const deviceType = deviceTypeIdentifier?.split('.').at(-1) ?? null;
      const wasBooted = (lastBootedAt ?? lastUsedAt ?? null) !== null;
      return { ...device, wasBooted, runtime: runtimeName(runtime), deviceType };
    }
    const reason = `a device under "${runtime}" has no string "udid" and "name"`;
    throw unreadable(reason, output, z.prettifyError(parsed.error));
  });
}

/**
 * Every simulator in the output of `xcrun simctl list devices --json`. Anything else (no output,
 * a warning instead of JSON, JSON of another shape) is one `TargusError` that says so plainly.
 */
export function parseDeviceList(output: string): ListedDevice[] {
  if (output.trim() === '') throw unreadable(`\`${listCommand}\` printed nothing`, output, '');
  const list = DeviceList.safeParse(parseJson(output));
  if (!list.success) {
    const reason = 'its JSON has no "devices" object mapping each runtime to a list of devices';
    throw unreadable(reason, output, z.prettifyError(list.error));
  }
  return Object.entries(list.data.devices).flatMap(([runtime, entries]) =>
    devicesOf(runtime, entries, output),
  );
}
