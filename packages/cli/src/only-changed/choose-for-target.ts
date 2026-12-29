import type { CiContext } from '../run/ci-context.ts';
import { placeOf, type RunGitInfo } from '../run/run-build.ts';
import type { PreparedTarget } from '../run/prepare-target.ts';
import {
  onlyChangedStories,
  type ChooseStories,
  type OnlyChanged,
  type OnlyChangedInput,
  type OnlyChangedReport,
} from './choose-stories.ts';

/** What a run hands to the capture of one target, and reads back after it. */
export interface TargetChooser {
  /** Undefined when the run captures every story without asking. */
  readonly choose: ChooseStories | undefined;
  readonly report: () => OnlyChangedReport | null;
}

interface ChooserInput extends Pick<OnlyChangedInput, 'api' | 'log'> {
  readonly onlyChanged: OnlyChanged;
  readonly git: RunGitInfo;
  readonly ci: CiContext;
}

/** The choice of stories for one target: each has its own baseline. */
export function chooserFor(
  { target, scope }: Pick<PreparedTarget, 'target' | 'scope'>,
  { onlyChanged, git, ci, api, log }: ChooserInput,
): TargetChooser {
  if (target.kind === 'dir' || onlyChanged === false) {
    return { choose: undefined, report: () => null };
  }
  const place = placeOf({ git, ci, ...scope, appearance: null });
  const isDefaultBranch = ci.trigger === 'main' && onlyChanged !== 'always';
  return onlyChangedStories({ api, place, isDefaultBranch, log });
}
