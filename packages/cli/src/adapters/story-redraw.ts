import type { AppConnection } from './app-connection.ts';
import type { Waits } from './waits.ts';

/** Waits for a story on screen, if there is one, while the app draws it again from the start. */
export class StoryRedraw {
  /** `graceMs` is how long the app gets to report a story, its images included. */
  constructor(
    private readonly waits: Waits,
    private readonly graceMs: number,
  ) {}

  /**
   * Wait for the story to be drawn in the globals, or at the text size, that just changed. During a
   * capture the decorator mounts it anew and says so; a play function has to be asked for. False when
   * the time ran out.
   */
  async drawn(app: AppConnection, storyId: string | null, left: () => number): Promise<boolean> {
    const { tracker } = app;
    if (storyId === null) return true;
    const answered = () => tracker.answer(storyId) !== undefined || undefined;
    const isAwake = app.ping();
    const isDone = () => answered() ?? (isAwake() || undefined);
    if ((await this.waits.until(isDone, left())) === undefined) return false;
    if (app.supportsCapture) await this.waits.until(answered, Math.min(left(), this.graceMs));
    if (!tracker.hasPlay(storyId) || tracker.outcomeOf(storyId).kind === 'error') return true;
    app.play(storyId);
    return this.isRendered(app, storyId, left);
  }

  /** Have the story mounted and rendered from the start, play function included. False as above. */
  async replay(app: AppConnection, storyId: string | null, left: () => number): Promise<boolean> {
    if (storyId === null) return true;
    app.replay(storyId);
    return this.isRendered(app, storyId, left);
  }

  private async isRendered(app: AppConnection, storyId: string, left: () => number) {
    const isRendered = () => app.tracker.isRendered(storyId) || undefined;
    return (await this.waits.until(isRendered, left())) === true;
  }
}
