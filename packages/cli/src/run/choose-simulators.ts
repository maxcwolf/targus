import { isTargusError } from '@targus/core';

import type { ChosenSimulator } from '../adapters/simulators.adapter.ts';
import { describePlan, type Machine } from './device-plan.ts';
import { chooseSimulator, type PreparedDevice } from './prepare-target.ts';
import type { PublishContext } from './publish-capture.ts';
import { placeOf } from './run-build.ts';

/** A device with the simulator it is captured on. */
export interface DeviceChoice {
  readonly prepared: PreparedDevice;
  readonly simulator: { readonly udid: string } | ChosenSimulator;
}

/** The system of the build a capture of `scope` will be compared with; null when there is none. */
async function baselineRuntime(
  { scope }: PreparedDevice,
  { api, git, ci }: PublishContext,
): Promise<string | null> {
  try {
    const { baseline } = await api.findBaseline(placeOf({ git, ci, ...scope, appearance: null }));
    return baseline?.runtime ?? null;
  } catch (error) {
    // A server older than the question: as without a baseline.
    if (isTargusError(error) && error.code === 'not_found') return null;
    throw error;
  }
}

export interface ChooseSettings {
  /** How many simulators may run at once. */
  readonly simulators: number;
  readonly machine: Machine;
  readonly log: (line: string) => void;
}

/** Choose the simulator of each device, before any of them starts, and say which it is. */
export async function chooseSimulators(
  devices: readonly PreparedDevice[],
  context: PublishContext,
  { simulators, machine, log }: ChooseSettings,
): Promise<DeviceChoice[]> {
  const choices: DeviceChoice[] = [];
  const own: ChosenSimulator[] = [];
  for (const prepared of devices) {
    const { simulator, warning } = await chooseSimulator(prepared, () =>
      baselineRuntime(prepared, context),
    );
    if (warning !== null) log(`warning: ${warning}`);
    if ('type' in simulator) own.push(simulator);
    choices.push({ prepared, simulator });
  }
  if (own.length === 0) return choices;
  const isCi = context.ci.url !== null;
  for (const line of describePlan({ devices: own, simulators, machine, isCi })) log(line);
  return choices;
}
