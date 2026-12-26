import type {
  CaptureMode,
  ShownStory,
  StoryIndexEntry,
  StorybookChannel,
  StorySelection,
} from './storybook-channel.ts';

/**
 * What selecting a story does in a `FakeStorybookChannel`: a selection result, a timeout, or the
 * app dropping its connection, as a crash mid-render would (the selection never answers).
 */
export type FakeStoryOutcome =
  StorySelection | { readonly kind: 'timeout' } | { readonly kind: 'disconnect' };

/** A `StorybookChannel` with a fixed index and scripted per-story outcomes. */
export interface FakeStorybookChannel extends StorybookChannel {
  /** Story ids passed to `selectStory`, oldest first. */
  readonly selected: readonly string[];
  /** The mode name of each selection in `selected`; `null` when none was passed. */
  readonly selectedModes: readonly (string | null)[];
  /** Whether `close()` has been called. */
  readonly closed: boolean;
  /** Script what selecting `storyId` does from now on. The default is `rendered`. */
  setOutcome(storyId: string, outcome: FakeStoryOutcome): void;
  /**
   * Script what the app shows after each of the next screenshots of `storyId`, oldest first.
   * After those, and by default, it shows the story.
   */
  queueShown(storyId: string, ...shown: readonly ShownStory[]): void;
  /** Script whether something in the story selected last never holds still. Default false. */
  setAnimating(storyId: string): void;
  /** Make selecting `storyId` open a native dialog: `dialogOpened` until the next `relaunch`. */
  setOpensDialog(storyId: string): void;
  /** Drop the app's connection: `whenDisconnected()` resolves. */
  disconnect(): void;
}

export interface FakeStorybookChannelOptions {
  /** Whether the channel captures modes, as the web channel does. Default false. */
  readonly supportsModes?: boolean;
  /** Whether the app reports through `withTargus`. Default true. */
  readonly decorated?: boolean;
}

/** Scripted answers to `shownStory`, by story. */
function createShownQueue(): Pick<FakeStorybookChannel, 'queueShown'> & {
  readonly shownStory: (storyId: string) => ShownStory;
} {
  const next = new Map<string, ShownStory[]>();
  return {
    queueShown: (storyId, ...shown) => {
      next.set(storyId, [...(next.get(storyId) ?? []), ...shown]);
    },
    shownStory: (storyId) => next.get(storyId)?.shift() ?? { kind: 'shown' },
  };
}

/** Which stories animate, which open a dialog, and whether one is open. */
function createLeftovers(selected: readonly string[]) {
  const animating = new Set<string>();
  const openers = new Set<string>();
  /** Selections made before the last relaunch, whose dialogs are gone. */
  let closed = 0;
  return {
    setAnimating: (storyId: string) => {
      animating.add(storyId);
    },
    setOpensDialog: (storyId: string) => {
      openers.add(storyId);
    },
    isAnimating: () => Promise.resolve(animating.has(selected.at(-1) ?? '')),
    get dialogOpened() {
      return selected.slice(closed).some((storyId) => openers.has(storyId));
    },
    relaunch: async (launch: () => Promise<void>) => {
      await launch();
      closed = selected.length;
    },
  };
}

function createConnection(): Pick<FakeStorybookChannel, 'disconnect' | 'whenDisconnected'> {
  let disconnect = (): void => undefined;
  const disconnected = new Promise<void>((resolve) => {
    disconnect = resolve;
  });
  return {
    disconnect: () => {
      disconnect();
    },
    whenDisconnected: () => disconnected,
  };
}

export function createFakeStorybookChannel(
  index: readonly StoryIndexEntry[] = [],
  options: FakeStorybookChannelOptions = {},
): FakeStorybookChannel {
  const selected: string[] = [];
  const selectedModes: (string | null)[] = [];
  const leftovers = createLeftovers(selected);
  const outcomes = new Map<string, FakeStoryOutcome>();
  const unanswered: ((error: Error) => void)[] = [];
  const connection = createConnection();
  let closed = false;

  return {
    supportsModes: options.supportsModes ?? false,
    decorated: options.decorated ?? true,
    selected,
    selectedModes,
    get closed() {
      return closed;
    },
    setOutcome: (storyId, outcome) => {
      outcomes.set(storyId, outcome);
    },
    ...createShownQueue(),
    ...leftovers,
    get dialogOpened() {
      return leftovers.dialogOpened;
    },
    ...connection,
    getIndex: () => Promise.resolve(index.map((entry) => ({ ...entry }))),
    selectStory: (storyId, timeoutMs, mode?: CaptureMode) => {
      selected.push(storyId);
      selectedModes.push(mode?.name ?? null);
      const outcome = outcomes.get(storyId) ?? { kind: 'rendered' };
      if (outcome.kind === 'timeout') {
        return Promise.reject(new Error(`timeout after ${timeoutMs}ms waiting for ${storyId}`));
      }
      if (outcome.kind === 'disconnect') {
        connection.disconnect();
        // Like the real channel: nothing answers, and close() rejects the wait.
        return new Promise<StorySelection>((_resolve, reject) => unanswered.push(reject));
      }
      return Promise.resolve(outcome);
    },
    close: () => {
      closed = true;
      for (const reject of unanswered.splice(0)) reject(new Error('channel closed'));
      return Promise.resolve();
    },
  };
}
