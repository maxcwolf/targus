import { Appearance, BuildTarget, ContentSize } from '@targus/core';
import { z } from 'zod';

/** The `target` of a device in a list. It is also the name of a directory. */
const DeviceTarget = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]{0,31}$/,
    "expected up to 32 lowercase letters, digits and dashes, e.g. 'ipad'",
  );

/** A simulator type, such as `iPhone 16`, and what keeps its builds apart from the others'. */
const DeviceConfig = z.union(
  [
    z
      .string()
      .min(1)
      .transform((name): { name: string; target?: string | undefined } => ({ name })),
    z.strictObject({ name: z.string().min(1), target: DeviceTarget.optional() }),
  ],
  "expected a simulator type such as 'iPhone 16', or { name, target } with a target of up to 32 " +
    "lowercase letters, digits and dashes, such as 'ipad'",
);
export type DeviceConfig = z.infer<typeof DeviceConfig>;

const IosSettings = z.strictObject({
  app: z.string().min(1).optional(),
  /** What to capture on: targus finds or creates simulators of its own (ADR 0069). */
  devices: z.array(DeviceConfig).min(1, 'name at least one device').optional(),
  /** The iOS version of those simulators, such as `iOS 26.0` (default: the baseline build's). */
  runtime: z.string().min(1).optional(),
  udid: z.string().min(1).optional(),
  deviceName: z.string().min(1).optional(),
  appearance: Appearance.optional(),
  /** What every story is also captured in, unless it sets its own list (ADR 0062). */
  appearances: z.array(Appearance).optional(),
  contentSizes: z.array(ContentSize).optional(),
  bundleId: z.string().min(1).optional(),
  target: BuildTarget.min(1).optional(),
});

type IosSettings = z.infer<typeof IosSettings>;

/** The settings that say of one device what `devices` says of each. */
const oneDeviceSettings = ['udid', 'deviceName', 'target'] as const;

/** `"A"`, `"A" and "B"`, `"A", "B" and "C"`. */
function namesOf(devices: readonly DeviceConfig[]): string {
  const names = devices.map(({ name }) => `"${name}"`);
  const last = names.pop() ?? '';
  return names.length === 0 ? last : `${names.join(', ')} and ${last}`;
}

/** What is wrong with `devices`, or null. */
function devicesProblem({ devices, appearance, ...settings }: IosSettings): string | null {
  if (devices === undefined) return null;
  const beside = oneDeviceSettings.find((key) => settings[key] !== undefined);
  if (beside !== undefined) return `devices takes the place of ${beside}: leave ${beside} out`;
  const lower = devices.map(({ name }) => name.toLowerCase());
  const again = devices.find(({ name }, at) => lower.indexOf(name.toLowerCase()) !== at);
  if (again !== undefined) return `"${again.name}" is listed twice`;
  const unnamed = devices.filter(({ target }) => target === undefined);
  if (unnamed.length > 1) {
    return (
      `${namesOf(unnamed)} have no target: give ` +
      `${unnamed.length === 2 ? 'one of them' : 'all but one of them'} a target, e.g. target: 'ipad'`
    );
  }
  const targets = devices.map(({ target }) => target ?? (appearance === 'dark' ? 'dark' : ''));
  const twice = targets.find((target, at) => targets.indexOf(target) !== at);
  return twice === undefined
    ? null
    : `${namesOf(devices.filter((_, at) => targets[at] === twice))} have the same target, ${twice}`;
}

/** `platforms.ios` of the targus config. */
export const IosConfig = IosSettings.superRefine((settings, context) => {
  const message = devicesProblem(settings);
  if (message !== null) context.addIssue({ code: 'custom', path: ['devices'], message });
});
export type IosConfig = z.infer<typeof IosConfig>;
