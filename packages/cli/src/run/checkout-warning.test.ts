import { describe, expect, it } from 'vitest';

import { createFakeExec } from '../setup/app-dir.fake.ts';
import { checkoutWarning } from './checkout-warning.ts';

const sha = 'a'.repeat(40);

describe('checkoutWarning', () => {
  it('says that a file is not in the commit the build is for', async () => {
    const { exec, calls } = createFakeExec({ status: ' M src/Button.tsx\n', branch: '' });

    expect(await checkoutWarning(sha, '/app', exec)).toEqual([
      'warning: 1 file is not committed, but this build is published for commit aaaaaaa and sets its ' +
        'check: commit and push first, or use `targus capture` to only look',
    ]);
    // Every new file, and not only the folder it is in.
    expect(calls).toEqual(['git -C /app status --porcelain --untracked-files=all']);
  });

  it('says that GitHub cannot show a check on a commit that is not pushed', async () => {
    const { exec } = createFakeExec({ status: '', 'branch -r --contains': '', remote: 'origin\n' });

    expect(await checkoutWarning(sha, '/app', exec)).toEqual([
      'warning: commit aaaaaaa does not look pushed, and GitHub shows a check only on a commit it ' +
        'has: push it first',
    ]);
  });

  it.each<[string, Record<string, string>]>([
    [
      'a pushed commit',
      { status: '', 'branch -r --contains': '  origin/main\n', remote: 'origin' },
    ],
    ['a repository without a remote', { status: '', 'branch -r --contains': '', remote: '' }],
    ['a commit this checkout does not have', { status: '', remote: 'origin' }],
    ['a git that fails', {}],
  ])('says nothing of %s', async (_, answers) => {
    expect(await checkoutWarning(sha, '/app', createFakeExec(answers).exec)).toEqual([]);
  });
});
