import path from 'node:path';

import { firstFile, readText } from './app-files.ts';

/** A file to write; `before` is null for one that does not exist yet. */
export interface FileChange {
  /** Relative to the app's folder. */
  readonly path: string;
  readonly before: string | null;
  readonly after: string;
  /** What it is for, in a few words. */
  readonly why: string;
}

export interface SetupPlan {
  /** Packages to add to the app's dev dependencies. */
  readonly install: readonly string[];
  readonly changes: readonly FileChange[];
  /** What is there already and stays as it is. */
  readonly kept: readonly string[];
  /** What the user has to do by hand, since init cannot. */
  readonly byHand: readonly string[];
  /** Whether iOS is to be captured; not when the config that is there names Android alone. */
  readonly isForIos: boolean;
}

/** Collects what a setup comes to, one file at a time. */
export class PlanBuilder {
  readonly changes: FileChange[] = [];
  readonly kept: string[] = [];
  readonly byHand: string[] = [];

  constructor(private readonly root: string) {}

  /** Write `file` unless there is one, whatever it holds. */
  async create(file: string, after: string, why: string): Promise<void> {
    if ((await readText(path.join(this.root, file))) !== null) this.kept.push(file);
    else this.changes.push({ path: file, before: null, after, why });
  }

  /** Whether `create` found no such file. */
  creates(file: string): boolean {
    return this.changes.some((change) => change.path === file && change.before === null);
  }

  /** Change one of the app's own files, or say how to when it is written in an unknown way. */
  async edit(options: {
    readonly names: readonly string[];
    readonly change: (text: string) => string | null;
    readonly why: string;
    readonly instead: string;
  }): Promise<void> {
    const file = await firstFile(this.root, options.names);
    const after = file === null ? null : options.change(file.text);
    if (file === null || after === null) {
      this.byHand.push(`${file?.path ?? options.names[0] ?? ''}: ${options.instead}`);
    } else if (after === file.text) this.kept.push(file.path);
    else this.changes.push({ path: file.path, before: file.text, after, why: options.why });
  }
}
