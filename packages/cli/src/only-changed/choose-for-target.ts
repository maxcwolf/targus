import type { CiContext } from '../run/ci-context.ts';
import { placeOf, type RunGitInfo } from '../run/run-build.ts';
import type { RunTarget } from '../run/run-targets.ts';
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
  target: RunTarget,
  { onlyChanged, git, ci, api, log }: ChooserInput,
): TargetChooser {
  if (target.kind === 'dir' || onlyChanged === false) {
    return { choose: undefined, report: () => null };
  }
  const place = placeOf({
    ...{ git, ci, platform: target.kind },
    appearance: target.kind === 'ios' ? target.appearance : null,
    ...(target.buildTarget === undefined ? {} : { target: target.buildTarget }),
  });
  const isDefaultBranch = ci.trigger === 'main' && onlyChanged !== 'always';
  return onlyChangedStories({ api, place, isDefaultBranch, log });
}
