import { rm } from 'node:fs/promises';

import {
  jsonReport,
  junitReport,
  writeReport,
  type PublishedBuild,
  type RunEnd,
} from './run-report.ts';
import type { TargusApi } from './targus-api.ts';

/** `--json` and `--junit-report`: files to write what came of the run to. */
export interface ReportFlags {
  readonly json?: string;
  readonly junitReport?: string;
}

/**
 * The reports a run leaves for the CI (ADR 0058), also when it published nothing: a script that
 * reads one learns why, and never finds what an earlier run left there.
 */
export class RunReports {
  private isWritten = false;

  constructor(
    private readonly flags: ReportFlags,
    private readonly log: (line: string) => void,
  ) {}

  /** Remove what an earlier run left, in case this one ends without a chance to write. */
  async clear(): Promise<void> {
    const { json, junitReport: junit } = this.flags;
    for (const file of [json, junit]) {
      // One that cannot be removed cannot be written either, which is said then.
      if (file !== undefined) await rm(file, { force: true }).catch(() => undefined);
    }
  }

  /** Report the builds as the server stored them. */
  async write(
    api: Pick<TargusApi, 'listSnapshots'>,
    outputs: readonly PublishedBuild['output'][],
    end: RunEnd,
  ): Promise<void> {
    await this.attempt(end, () =>
      Promise.all(
        outputs.map(async (output) => ({ output, ...(await api.listSnapshots(output.build.id)) })),
      ),
    );
  }

  /** Report a run that ended before it got to `write`. */
  async writeFailure(end: RunEnd): Promise<void> {
    if (!this.isWritten) await this.attempt(end, () => Promise.resolve([]));
  }

  /**
   * The builds are published by now, or the run has failed, so a report that cannot be written does
   * not fail the run, nor hide why it did.
   */
  private async attempt(
    end: RunEnd,
    readBuilds: () => Promise<readonly PublishedBuild[]>,
  ): Promise<void> {
    const { json, junitReport: junit } = this.flags;
    this.isWritten = true;
    if (json === undefined && junit === undefined) return;
    try {
      const builds = await readBuilds();
      if (json !== undefined) await writeReport(json, jsonReport(builds, end));
      if (junit !== undefined) await writeReport(junit, junitReport(builds, end));
    } catch (caught) {
      const why = caught instanceof Error ? caught.message : String(caught);
      this.log(`warning: could not write the reports: ${why}`);
    }
  }
}
