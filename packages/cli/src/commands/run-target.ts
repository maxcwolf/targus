import { rm } from 'node:fs/promises';
import path from 'node:path';

import { isEmptyCapture } from '../capture/empty-capture.ts';
import { InterruptedError } from '../capture/interrupt.ts';
import { chooserFor, type TargetChooser } from '../only-changed/choose-for-target.ts';
import type { OnlyChanged, OnlyChangedReport } from '../only-changed/choose-stories.ts';
import { loadCapture, type LoadedCapture } from '../run/load-capture.ts';
import type { PreparedTarget } from '../run/prepare-target.ts';
import { publishCapture, type PublishContext, type PublishDeps } from '../run/publish-capture.ts';
import type { RunBuildOutput } from '../run/run-build.ts';
import { formatRunSummary } from '../run/run-summary.ts';
import type { TargetOutcome } from '../run/targets-summary.ts';

/** A published build, and what `--only-changed` made of its capture. */
export interface PublishedTarget extends RunBuildOutput {
  readonly onlyChanged: OnlyChangedReport | null;
}

/** One target of a run, from its capture directory to its build. */
export interface TargetRunOptions {
  readonly prepared: PreparedTarget;
  /** What the log calls it, when the run has several. */
  readonly label: string;
  readonly dir: string;
  /** Nobody else knows of `dir`, so it is removed with a capture that failed. */
  readonly isTemporary: boolean;
  /** The run has no other target, so its error is the error of the run. */
  readonly isAlone: boolean;
  /** Its lines are mixed with those of others, so each says whose it is. */
  readonly isMixed: boolean;
  readonly onlyChanged: OnlyChanged;
  readonly context: PublishContext;
  readonly deps: PublishDeps;
}

/**
 * Whatever goes wrong with a target stays with it: its check fails and `error` says why, and the
 * others go on (ADR 0038, ADR 0069).
 */
export class TargetRun implements TargetOutcome {
  output: PublishedTarget | null = null;
  error: Error | null = null;
  /** The directory holds a capture that is worth publishing, whatever comes of it now. */
  private isCaptured = false;
  readonly prepared: PreparedTarget;
  readonly label: string;
  readonly dir: string;
  /** Which stories the capture may leave out. */
  readonly chooser: TargetChooser;

  constructor(private readonly options: TargetRunOptions) {
    this.prepared = options.prepared;
    this.label = options.label;
    this.dir = path.resolve(options.dir);
    const { prepared, context, onlyChanged } = options;
    this.chooser = chooserFor(prepared, { ...context, onlyChanged, log: this.log });
  }

  /** The capture is over: publish it, or with `error` give the target up. */
  async captured(error: Error | null): Promise<void> {
    if (error !== null) return this.failed(error);
    try {
      this.log(`loading capture from ${this.dir}`);
      const capture = await loadCapture(this.dir);
      this.isCaptured = !isEmptyCapture(capture.report);
      this.output = await this.publish(capture);
    } catch (caught) {
      this.sayHowToPublish();
      await this.failed(caught instanceof Error ? caught : new Error(String(caught)));
      return;
    }
    await this.discard();
  }

  /** Every capture of the run has ended early, for a reason that is not of this target. */
  async stopped(error: Error): Promise<void> {
    if (this.output !== null || this.error !== null) return;
    if (this.isCaptured) this.sayHowToPublish();
    else if (error instanceof InterruptedError) await this.discard();
    else await this.failed(error);
  }

  private readonly log = (line: string): void => {
    const { isMixed, label, deps } = this.options;
    deps.log(isMixed ? `[${label}] ${line}` : line);
  };

  private async publish(capture: LoadedCapture): Promise<PublishedTarget> {
    const { context, deps, isMixed, label } = this.options;
    const { log } = this;
    const output = await publishCapture(capture, this.prepared, context, { ...deps, log });
    // At once, so that no line of another device comes between.
    const summary = formatRunSummary(output);
    for (const line of isMixed ? [`== ${label} ==`, ...summary] : summary) deps.log(line);
    return { ...output, onlyChanged: this.chooser.report() };
  }

  get publishCommand(): string | null {
    if (!this.isCaptured) return null;
    const { deviceName, buildTarget } = this.prepared.target;
    const names = [
      ...(deviceName === undefined ? [] : [` --device-name "${deviceName}"`]),
      ...(buildTarget === undefined ? [] : [` --target "${buildTarget}"`]),
    ];
    return `targus run --from-capture "${this.dir}"${names.join('')}`;
  }

  /** When the server, or the way to it, let the run down after the capture. */
  private sayHowToPublish(): void {
    const { publishCommand } = this;
    if (publishCommand === null || this.prepared.target.kind === 'dir') return;
    this.log(`the capture is complete; to publish it without capturing again: ${publishCommand}`);
  }

  private async failed(error: Error): Promise<void> {
    const { isAlone, isMixed, label } = this.options;
    this.error = error;
    const failure = `failed: ${error.message}`;
    if (!isAlone) this.log(isMixed ? failure : `${label} ${failure}`);
    if (!this.isCaptured) await this.discard();
    await this.failCheck();
  }

  /** Remove a directory that nobody else knows of, once nothing in it is needed any more. */
  private async discard(): Promise<void> {
    if (!this.options.isTemporary) return;
    await rm(this.dir, { recursive: true, force: true }).catch(() => undefined);
  }

  /**
   * Without a build there would be no check, and a pull request that requires it would wait for
   * ever without a word. Only an attempt: the run fails as it is.
   */
  private async failCheck(): Promise<void> {
    const { api, git, ci } = this.options.context;
    const request = { sha: git.sha, ...this.prepared.scope, ciUrl: ci.url };
    await api.skipReview({ ...request, outcome: 'failed' }).catch(() => undefined);
  }
}
