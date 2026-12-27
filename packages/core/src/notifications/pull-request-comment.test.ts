import { describe, expect, it } from 'vitest';

import { emptyTally, type SnapshotTally } from '../build-status.ts';
import { commentMarker, pullRequestComment, type CommentedTarget } from './pull-request-comment.ts';

const project = { id: 'p1', name: 'storefront' };
const newSha = `def5678${'0'.repeat(33)}`;
const oldSha = `abc1234${'0'.repeat(33)}`;

const tallyOf = (
  counts: Partial<SnapshotTally['counts']>,
  undecided: Partial<Pick<SnapshotTally, 'pendingCount' | 'deniedCount'>> = {},
): SnapshotTally => ({
  ...emptyTally,
  ...undecided,
  counts: { ...emptyTally.counts, ...counts },
});

const pending = tallyOf({ changed: 9, new: 2, removed: 1 }, { pendingCount: 11 });
const approved = tallyOf({ changed: 4 });
const denied = tallyOf({ changed: 1 }, { deniedCount: 1 });
const setAside = tallyOf({ quarantined: 1 });
const failed = tallyOf({ error: 2, quarantined: 1 });

function shown(
  number: number,
  tally: SnapshotTally,
  build: Partial<CommentedTarget['build']> = {},
): CommentedTarget {
  return {
    build: { number, platform: 'ios', target: '', sha: newSha, ...build },
    tally,
    url: `https://targus.test/builds/b${number}`,
    unfinished: false,
    hasBaseline: true,
  };
}

const died: CommentedTarget = { ...shown(1, emptyTally), unfinished: true };

const bodyOf = (builds: readonly CommentedTarget[]) => pullRequestComment(project, builds)?.body;
const headlineOf = (builds: readonly CommentedTarget[]) => bodyOf(builds)?.split('\n')[1];

describe('pullRequestComment', () => {
  it('shows the newest build of every platform and target', () => {
    const builds = [
      shown(127, emptyTally, { platform: 'web', sha: oldSha }),
      shown(129, approved, { target: 'dark' }),
      shown(128, pending),
    ];

    expect(bodyOf(builds)).toBe(`<!-- targus:p1 -->
**targus: visual changes need review**

| Captured on | Result | Changes | Build |
| --- | --- | --- | --- |
| iOS | [Needs review](https://targus.test/builds/b128) | 9 changed, 2 new, 1 removed | 128 |
| iOS (dark) | [Approved](https://targus.test/builds/b129) | 4 changed | 129 |
| Web | [No visual changes](https://targus.test/builds/b127) |  | 127, from \`abc1234\` |

<sub>storefront at \`def5678\`. This comment is updated as builds are reviewed.</sub>`);
    expect(bodyOf(builds)?.startsWith(commentMarker('p1'))).toBe(true);
  });

  it.each([
    ['a run did not finish', [died]],
    ['stories failed to render', [shown(1, failed), shown(2, denied, { platform: 'web' })]],
    ['visual changes were denied', [shown(1, denied), shown(2, pending, { platform: 'web' })]],
    ['visual changes need review', [shown(1, pending), shown(2, approved, { platform: 'web' })]],
    ['visual changes are approved', [shown(1, approved), shown(2, emptyTally, { target: 'b' })]],
    ['nothing to review', [shown(1, setAside), shown(2, emptyTally, { target: 'b' })]],
    ['no visual changes', [shown(1, emptyTally)]],
  ])('says in the headline that %s, which is the worst of the rows', (headline, builds) => {
    expect(headlineOf(builds)).toBe(`**targus: ${headline}**`);
  });

  it('names a run that did not finish, failures and quarantined stories in the row', () => {
    expect(bodyOf([died])).toContain('| [Did not finish](');
    expect(bodyOf([shown(1, failed)])).toContain('| 2 failed to render, 1 quarantined | 1 |');
    expect(bodyOf([shown(1, setAside)])).toMatch(/\[Nothing to review\]\S+ \| 1 quarantined \|/);
  });
});

describe('pullRequestComment without a baseline', () => {
  const first = { ...shown(1, tallyOf({ new: 92 }, { pendingCount: 92 })), hasBaseline: false };

  it('says that everything is new, instead of that it changed', () => {
    expect(headlineOf([first])).toBe('**targus: no baseline yet, new stories need review**');
    expect(bodyOf([first])).toContain(' | 92 new, no baseline yet | 1 |');
  });

  it('says so only in the row when another one has changes, and not once it is approved', () => {
    const web = shown(2, pending, { platform: 'web' });

    expect(headlineOf([first, web])).toBe('**targus: visual changes need review**');
    expect(bodyOf([first, web])).toContain('| 92 new, no baseline yet |');
    expect(bodyOf([{ ...first, tally: tallyOf({ new: 92 }) }])).toContain('| 92 new | 1 |');
  });
});

describe('pullRequestComment, at its limits', () => {
  it('is worth starting a comment only when somebody has something to do', () => {
    const isWorthWriting = (...builds: CommentedTarget[]) =>
      pullRequestComment(project, builds)?.isWorthWriting;

    expect(isWorthWriting(shown(1, pending))).toBe(true);
    expect(isWorthWriting(shown(1, denied), shown(2, approved, { target: 'b' }))).toBe(true);
    expect(isWorthWriting(shown(1, approved), shown(2, emptyTally, { target: 'b' }))).toBe(false);
    expect(isWorthWriting(shown(1, setAside))).toBe(false);
    expect(pullRequestComment(project, [])).toBeNull();
  });

  it('writes a target and a name as text, which notifies nobody', () => {
    const target = 'a|b @anna [x](y) <b>\nz';
    const body = pullRequestComment({ id: 'p1', name: '@team *x*' }, [
      shown(1, pending, { target }),
    ])?.body;

    expect(body).toContain('| iOS (a\\|b @\u200banna \\[x\\]\\(y\\) \\<b\\> z) | [Needs review]');
    expect(body).toContain('<sub>@\u200bteam \\*x\\* at');
  });

  it('stops after twenty rows and says how many are left', () => {
    const builds = Array.from({ length: 25 }, (_, index) =>
      shown(index + 1, emptyTally, { target: `t${String(index).padStart(2, '0')}` }),
    );
    const rows = bodyOf(builds)
      ?.split('\n')
      .filter((line) => line.startsWith('| iOS'));

    expect(rows).toHaveLength(20);
    expect(rows?.[0]).toContain('iOS (t00)');
    expect(bodyOf(builds)).toContain('\n5 more not shown.\n');
  });
});
