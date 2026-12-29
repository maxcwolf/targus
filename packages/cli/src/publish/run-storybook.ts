import { exists } from '../capture/storybook-dir.ts';
import type { ProjectConfig } from '../project-config.ts';
import { checkBuiltStorybook } from './built-storybook.ts';
import { publishStorybook, type PublishStorybookInput } from './publish-storybook.ts';

type Log = (line: string) => void;

/** The checks of a run are about the captures, so what is wrong with the Storybook is a warning. */
function warnNotPublished(log: Log, error: unknown): void {
  const why = error instanceof Error ? error.message : String(error);
  log(`warning: the Storybook is not published: ${why}`);
}

/**
 * The Storybook `targus run` publishes after its builds, or null; what is wrong with it is said
 * before anything slow starts. One the flag names has to be there. The one in the config may be
 * built in another CI job, which publishes it, so a run on a machine without it only says so.
 */
export async function storybookOfRun(
  flag: string | undefined,
  config: ProjectConfig | null,
  log: Log,
): Promise<string | null> {
  if (flag !== undefined) {
    await checkBuiltStorybook(flag, '--publish-storybook');
    return flag;
  }
  const dir = config?.publish?.storybook;
  if (dir === undefined) return null;
  if (!(await exists(dir))) {
    log(`storybook: not published by this run, since there is no ${dir}`);
    return null;
  }
  try {
    await checkBuiltStorybook(dir, 'publish.storybook');
    return dir;
  } catch (error) {
    warnNotPublished(log, error);
    return null;
  }
}

/** Publish the Storybook of a run, whose outcome it never changes. */
export async function publishAfterRun(input: PublishStorybookInput): Promise<void> {
  await publishStorybook(input).catch((error: unknown) => {
    warnNotPublished(input.log, error);
  });
}
