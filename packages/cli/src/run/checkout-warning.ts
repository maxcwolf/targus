import type { Exec } from '../adapters/exec.adapter.ts';
import { askGit, gitLines } from '../setup/detect-app.ts';
import { shortSha } from './baseline-note.ts';
import { plural } from './run-exit.ts';

/** Whether no branch of the remote has `sha`; not when git cannot say, or there is no remote. */
async function isUnpushed(sha: string, dir: string, exec: Exec): Promise<boolean> {
  if ((await askGit(exec, dir, ['branch', '-r', '--contains', sha])) !== '') return false;
  const remote = await askGit(exec, dir, ['remote']);
  return remote !== null && remote !== '';
}

/**
 * A warning that the working tree is not the commit `sha`: what somebody only tries out would set the
 * check of a commit that does not have it, and could become its baseline. Or that GitHub does not have
 * the commit, and so refuses its check. Nothing when git cannot say.
 */
export async function checkoutWarning(sha: string, dir: string, exec: Exec): Promise<string[]> {
  const files = await gitLines(exec, dir, ['status', '--porcelain', '--untracked-files=all']);
  if (files.length > 0) {
    return [
      `warning: ${plural(files.length, 'file is', 'files are')} not committed, but this build is ` +
        `published for commit ${shortSha(sha)} and sets its check: commit and push first, or use ` +
        '`targus capture` to only look',
    ];
  }
  if (!(await isUnpushed(sha, dir, exec))) return [];
  return [
    `warning: commit ${shortSha(sha)} does not look pushed, and GitHub shows a check only on a ` +
      'commit it has: push it first',
  ];
}
