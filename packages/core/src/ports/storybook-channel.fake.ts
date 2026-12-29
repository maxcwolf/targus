import type {
  CaptureMode,
  ReportedStory,
  ShownStory,
  StoryIndexEntry,
  StorybookChannel,
  StorySelection,
  Surface,
  SurfaceRequest,
} from './storybook-channel.ts';

/**
 * What selecting a story does in a `FakeStorybookChannel`: a selection result, a timeout, or the
 * app dropping its connection, as a crash mid-render would (the selection then fails).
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
  /**
   * Script how `storyId` is laid out at a height: `surface` answers it, or rejects with an `Error`
   * that is returned. A story without a script fits the screen.
   */
  setSurface(storyId: string, layout: (request: SurfaceRequest) => Surface | Error): void;
  /** What `surface` was asked for each story, oldest first. */
  readonly surfaceRequests: readonly (SurfaceRequest & { readonly storyId: string })[];
  /** Script what Storybook says of `storyId`; by default it says nothing. */
  setDescription(storyId: string, description: ReportedStory): void;
  /** Drop the app's connection: `whenDisconnected()` resolves. */
  disconnect(): void;
}

export interface FakeStorybookChannelOptions {
  /** Whether the channel captures modes, as the web channel does. Default false. */
  readonly supportsModes?: boolean;
  /** Whether the app reports through `withTargus`. Default true. */
  readonly decorated?: boolean;
}

/** A phone with a story that fits. */
const fits: Surface = {
  window: { width: 393, height: 852 },
  container: { y: 0, width: 393, height: 852 },
  lists: [],
  below: 0,
  above: 0,
  modal: null,
};

/** Scripted answers to `surface`, by story. */
function createSurfaces() {
  const layouts = new Map<string, (request: SurfaceRequest) => Surface | Error>();
  const surfaceRequests: (SurfaceRequest & { readonly storyId: string })[] = [];
  return {
    surfaceRequests,
    setSurface: (storyId: string, layout: (request: SurfaceRequest) => Surface | Error) => {
      layouts.set(storyId, layout);
    },
    surface: (storyId: string, request: SurfaceRequest) => {
      surfaceRequests.push({ storyId, ...request });
      const answer = layouts.get(storyId)?.(request) ?? fits;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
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

function createDescriptions(): Pick<FakeStorybookChannel, 'setDescription'> & {
  readonly describeStory: (storyId: string) => Promise<ReportedStory | null>;
} {
  const descriptions = new Map<string, ReportedStory>();
  return {
    setDescription: (storyId, description) => {
      descriptions.set(storyId, description);
    },
    describeStory: (storyId) => Promise.resolve(descriptions.get(storyId) ?? null),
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

/** The app's connection, which `connect` makes anew once it has dropped. */
function createConnection() {
  let isUp = false;
  let disconnect = (): void => undefined;
  let disconnected: Promise<void>;
  const connect = (): void => {
    if (isUp) return;
    isUp = true;
    disconnected = new Promise<void>((resolve) => {
      disconnect = resolve;
    });
  };
  connect();
  return {
    connect,
    disconnect: () => {
      isUp = false;
      disconnect();
    },
    whenDisconnected: () => disconnected,
  };
}

function answerTo(
  outcome: FakeStoryOutcome,
  storyId: string,
  timeoutMs: number,
): Promise<StorySelection> {
  if (outcome.kind === 'timeout') {
    return Promise.reject(new Error(`timeout after ${timeoutMs}ms waiting for ${storyId}`));
  }
  if (outcome.kind === 'disconnect') return Promise.reject(new Error('the app is gone'));
  return Promise.resolve(outcome);
}

/** Everything else that is scripted story by story. */
const createScripts = () => ({
  ...createDescriptions(),
  ...createShownQueue(),
  ...createSurfaces(),
});

export function createFakeStorybookChannel(
  index: readonly StoryIndexEntry[] = [],
  options: FakeStorybookChannelOptions = {},
): FakeStorybookChannel {
  const selected: string[] = [];
  const selectedModes: (string | null)[] = [];
  const leftovers = createLeftovers(selected);
  const outcomes = new Map<string, FakeStoryOutcome>();
  const { connect, ...connection } = createConnection();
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
    ...createScripts(),
    ...leftovers,
    get dialogOpened() {
      return leftovers.dialogOpened;
    },
    ...connection,
    relaunch: (launch) => {
      connect();
      return leftovers.relaunch(launch);
    },
    followSettings: async (change) => {
      await change();
      return 'drawn';
    },
    getIndex: () => Promise.resolve(index.map((entry) => ({ ...entry }))),
    selectStory: (storyId, timeoutMs, mode?: CaptureMode) => {
      selected.push(storyId);
      selectedModes.push(mode?.name ?? null);
      const outcome = outcomes.get(storyId) ?? { kind: 'rendered' };
      if (outcome.kind === 'disconnect') connection.disconnect();
      return answerTo(outcome, storyId, timeoutMs);
    },
    close: () => {
      closed = true;
      return Promise.resolve();
    },
  };
}
