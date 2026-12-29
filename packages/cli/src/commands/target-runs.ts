import path from 'node:path';

import { InterruptedError } from '../capture/interrupt.ts';
import { clearCapture } from '../capture/manifest.ts';
import type { ChooseStories, OnlyChanged } from '../only-changed/choose-stories.ts';
import type { DeviceChoice } from '../run/choose-simulators.ts';
import { captureName, forgetCaptures } from '../run/capture-dirs.ts';
import { nativeCaptureSettings } from '../run/ios-targets.ts';
import {
  isAndroid,
  isDevice,
  type PreparedAndroid,
  type PreparedDevice,
  type PreparedOther,
  type PreparedTarget,
} from '../run/prepare-target.ts';
import type { PublishContext, PublishDeps } from '../run/publish-capture.ts';
import { webCaptureSettings } from '../run/run-targets.ts';
import { optional } from '../run/target-flags.ts';
import type { DeviceOptions } from './capture-device.ts';
import type { DeviceRequest } from './capture-devices.ts';
import type { WebCaptureOptions } from './capture-web.ts';
import { TargetRun } from './run-target.ts';

/** The flags that say how to capture; what to capture comes from the targets (ADR 0038). */
export interface CaptureFlags extends Pick<
  DeviceOptions,
  | 'port'
  | 'host'
  | 'simulators'
  | 'settle'
  | 'stabilityGap'
  | 'renderTimeout'
  | 'attempts'
  | 'connectTimeout'
  | 'filter'
  | 'limit'
> {
  /** Where the capture is written, each in its own directory if there are several. */
  readonly out?: string;
}

export interface RunTargetsDeps extends PublishDeps {
  readonly captureDevices: (requests: readonly DeviceRequest[]) => Promise<void>;
  readonly captureWeb: (options: WebCaptureOptions) => Promise<unknown>;
  readonly makeTempDir: () => Promise<string>;
}

export interface RunTargetsInput {
  readonly prepared: readonly PreparedTarget[];
  /** The simulator of each iOS device among them. */
  readonly choices: readonly DeviceChoice[];
  readonly flags: CaptureFlags;
  readonly onlyChanged: OnlyChanged;
  readonly context: PublishContext;
  readonly deps: RunTargetsDeps;
}

function tuningFlags(flags: CaptureFlags) {
  return {
    settle: flags.settle,
    stabilityGap: flags.stabilityGap,
    renderTimeout: flags.renderTimeout,
    attempts: flags.attempts,
    ...(flags.filter === undefined ? {} : { filter: flags.filter }),
    ...(flags.limit === undefined ? {} : { limit: flags.limit }),
  };
}

function chosenBy({ chooser: { choose } }: TargetRun): { readonly choose?: ChooseStories } {
  return choose === undefined ? {} : { choose };
}

/** A device of either native platform, with the simulator or the emulator it is captured on. */
interface NativeChoice extends Pick<DeviceChoice, 'simulator'> {
  readonly prepared: PreparedDevice | PreparedAndroid;
}

function deviceOptions({ prepared, simulator }: NativeChoice, run: TargetRun, flags: CaptureFlags) {
  return {
    ...chosenBy(run),
    ...tuningFlags(flags),
    ...nativeCaptureSettings(prepared.target),
    ...{ simulator, out: run.dir, bundleId: prepared.bundleId, port: flags.port },
    ...(flags.host === undefined ? {} : { host: flags.host }),
    connectTimeout: flags.connectTimeout,
    ...(isAndroid(prepared)
      ? ({ platform: 'android', notes: prepared.notes } as const)
      : optional('simulators', flags.simulators)),
  };
}

const toError = (caught: unknown): Error =>
  caught instanceof Error ? caught : new Error(String(caught));

/** The targets of one run, captured and published. */
class TargetRuns {
  readonly runs: TargetRun[] = [];

  constructor(private readonly input: RunTargetsInput) {}

  /** The iOS devices together, so that they can share simulators and their time; the rest in turn. */
  async run(): Promise<void> {
    const { prepared, choices } = this.input;
    await this.forgetEarlier();
    for (const target of prepared) {
      if (isAndroid(target)) {
        await this.runDevices([{ prepared: target, simulator: { udid: target.serial } }]);
      } else if (!isDevice(target)) await this.runOther(target);
      else if (target === choices[0]?.prepared) await this.runDevices(choices);
    }
  }

  private get hasSeveralDevices(): boolean {
    return this.input.choices.length > 1;
  }

  /** What tells the target from the others of the run: also the name of its directory in `--out`. */
  private nameOf({ target }: PreparedTarget): string {
    if (target.kind === 'dir') return path.basename(path.resolve(target.dir));
    return this.hasSeveralDevices ? captureName(target) : target.kind;
  }

  private async start(prepared: PreparedTarget): Promise<TargetRun> {
    const { flags, onlyChanged, context, deps, prepared: all } = this.input;
    const { target, device } = prepared;
    const isMixed = target.kind === 'ios' && this.hasSeveralDevices;
    const name = this.nameOf(prepared);
    const label = isMixed ? (target.buildTarget ?? device ?? name) : name;
    if (all.length > 1 && !isMixed) deps.log(`== ${label} ==`);
    const run = new TargetRun({
      ...{ prepared, label, isMixed, onlyChanged, context, deps },
      dir: target.kind === 'dir' ? target.dir : await this.outputDir(name),
      isAlone: all.length === 1,
      isTemporary: flags.out === undefined && target.kind !== 'dir',
    });
    this.runs.push(run);
    return run;
  }

  /** Remove what an earlier run left in `--out`, so that it is never published for this commit. */
  private async forgetEarlier(): Promise<void> {
    const { prepared, flags } = this.input;
    const kinds = prepared.flatMap(({ target: { kind } }) => (kind === 'dir' ? [] : [kind]));
    if (flags.out === undefined || kinds.length < prepared.length) return;
    if (kinds.length > 1) return forgetCaptures(flags.out, kinds);
    await clearCapture(flags.out);
    for (const target of prepared) await clearCapture(path.join(flags.out, this.nameOf(target)));
  }

  private outputDir(name: string): Promise<string> {
    const { flags, deps, prepared } = this.input;
    if (flags.out === undefined) return deps.makeTempDir();
    return Promise.resolve(prepared.length > 1 ? path.join(flags.out, name) : flags.out);
  }

  /** The devices of one platform. */
  private async runDevices(choices: readonly NativeChoice[]): Promise<void> {
    const { flags, deps } = this.input;
    const started: TargetRun[] = [];
    const requests: DeviceRequest[] = [];
    for (const choice of choices) {
      const run = await this.start(choice.prepared);
      started.push(run);
      requests.push({
        options: deviceOptions(choice, run, flags),
        ...(choices.length > 1 ? { label: run.label } : {}),
        ended: (error) => run.captured(error),
      });
    }
    try {
      await deps.captureDevices(requests);
    } catch (caught) {
      const error = toError(caught);
      for (const run of started) await run.stopped(error);
      if (error instanceof InterruptedError) throw error;
    }
  }

  private async runOther(prepared: PreparedOther): Promise<void> {
    const { flags, deps } = this.input;
    const { target } = prepared;
    const run = await this.start(prepared);
    if (target.kind === 'dir') return run.captured(null);
    const options = {
      ...{ ...tuningFlags(flags), ...chosenBy(run) },
      ...{ ...webCaptureSettings(target), out: run.dir },
    };
    const error = await deps.captureWeb(options).then(() => null, toError);
    if (error instanceof InterruptedError) {
      await run.stopped(error);
      throw error;
    }
    await run.captured(error);
  }
}

/**
 * Capture and publish each target, in the order they are answered; one that fails does not stop the
 * others (ADR 0038, ADR 0069). Rejects with an `InterruptedError` when somebody stopped the run.
 */
export async function runTargets(input: RunTargetsInput): Promise<readonly TargetRun[]> {
  const targets = new TargetRuns(input);
  await targets.run();
  return targets.runs;
}
