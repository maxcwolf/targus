/**
 * Functions that run inside the browser page of a web capture and talk to Storybook's preview
 * (ADR 0037). `inPage` sends each one to the page. Each takes the page's `window` as its first
 * argument, which lets the unit tests call it in Node with a fake window.
 *
 * They rely on two Storybook preview globals that are not a public API:
 * `__STORYBOOK_ADDONS_CHANNEL__` (render events) and `__STORYBOOK_PREVIEW__` (its story store).
 */

/** How the preview said a story ended: it rendered, or it failed with this message. */
export type PreviewOutcome =
  { readonly kind: 'rendered' } | { readonly kind: 'error'; readonly message: string };

export interface PreviewChannel {
  on(event: string, listener: (payload?: unknown) => void): void;
  emit(event: string, payload?: unknown): void;
}

interface GlobalsStore {
  get(): Record<string, unknown>;
}

/** A story as the store has it, as far as a capture reads it. */
export interface PreparedStory {
  readonly parameters?: Record<string, unknown>;
  readonly argTypes?: Record<string, unknown>;
  readonly initialArgs?: Record<string, unknown>;
  readonly component?: unknown;
  readonly playFunction?: unknown;
}

export interface StoryStore {
  loadStory(input: { storyId: string }): Promise<PreparedStory>;
  /** The globals in force: `userGlobals` since Storybook 8, `globals` in 7. */
  readonly userGlobals?: GlobalsStore;
  readonly globals?: GlobalsStore;
}

/** What `recordPreview` leaves on the page for the other functions. */
export interface PreviewRecord {
  /** The first render or error event. */
  readonly outcome: Promise<PreviewOutcome>;
  /** How many times the story has rendered. */
  renders: number;
  /** Whether the play function of the story is running. */
  playing: boolean;
  /** An error the preview reported after the story had rendered. */
  lateError: string | null;
  /** Why the preview itself did not start: a broken `.storybook/preview`, for one. */
  previewError: string | null;
  /** The preview's story store, once it has one. */
  store(): StoryStore | undefined;
  /** Wait on the page's own timer, taken before a story can replace it with a fake one. */
  pause(ms: number): Promise<void>;
  nextFrame(): Promise<void>;
}

export interface PreviewWindow {
  __STORYBOOK_ADDONS_CHANNEL__?: PreviewChannel;
  __STORYBOOK_PREVIEW__?: { storyStoreValue?: StoryStore; storyStore?: StoryStore };
  __targus?: PreviewRecord;
  setTimeout(callback: () => void, ms: number): unknown;
  requestAnimationFrame(callback: () => void): unknown;
}

/** Record what the preview reports on its channel; `settle` takes the story's outcome. */
export function listenToPreview(
  channel: PreviewChannel,
  record: PreviewRecord,
  settle: (outcome: PreviewOutcome) => void,
): void {
  const fail = (message: string): void => {
    if (record.renders > 0) record.lateError ??= message;
    settle({ kind: 'error', message });
  };
  const messageOf = (payload: unknown): string => {
    const { message } = (payload ?? {}) as { message?: unknown };
    return typeof message === 'string' ? message : String(payload);
  };
  channel.on('storyRenderPhaseChanged', (payload) => {
    record.playing = ((payload ?? {}) as { newPhase?: unknown }).newPhase === 'playing';
  });
  channel.on('storyRendered', () => {
    record.renders += 1;
    settle({ kind: 'rendered' });
  });
  channel.on('storyThrewException', (error) => {
    fail(messageOf(error));
  });
  channel.on('playFunctionThrewException', (error) => {
    fail(`play function: ${messageOf(error)}`);
  });
  channel.on('storyErrored', (payload) => {
    const { title, description } = (payload ?? {}) as { title?: unknown; description?: unknown };
    fail(`${String(title)}: ${String(description)}`);
  });
  channel.on('storyMissing', (id) => {
    fail(`Storybook has no story ${String(id)}`);
  });
  channel.on('configError', (error) => {
    record.previewError = messageOf(error);
    fail(record.previewError);
  });
}

/**
 * Runs before Storybook's own scripts (an init script) and records, in `window.__targus`, what
 * the preview reports about the story the page opened. The channel does not exist yet at that
 * point, so a setter catches the moment Storybook assigns it.
 */
export function recordPreview(win: PreviewWindow, listen: typeof listenToPreview): void {
  const later = win.setTimeout.bind(win);
  const frame = win.requestAnimationFrame.bind(win);
  let settle: (outcome: PreviewOutcome) => void = () => undefined;
  const record: PreviewRecord = {
    outcome: new Promise((resolve) => {
      settle = resolve;
    }),
    renders: 0,
    playing: false,
    lateError: null,
    previewError: null,
    // Storybook 8 also has a `storyStore`, which throws until `storyStoreValue` is there.
    store: () => {
      const preview = win.__STORYBOOK_PREVIEW__;
      if (preview?.storyStoreValue !== undefined) return preview.storyStoreValue;
      try {
        return typeof preview?.storyStore?.loadStory === 'function'
          ? preview.storyStore
          : undefined;
      } catch {
        return undefined;
      }
    },
    pause: (ms) => new Promise((resolve) => later(resolve, ms)),
    nextFrame: () => new Promise((resolve) => frame(resolve)),
  };
  win.__targus = record;
  let current = win.__STORYBOOK_ADDONS_CHANNEL__;
  if (current !== undefined) {
    listen(current, record, settle);
    return;
  }
  Object.defineProperty(win, '__STORYBOOK_ADDONS_CHANNEL__', {
    configurable: true,
    enumerable: true,
    get: () => current,
    set: (channel: PreviewChannel) => {
      current = channel;
      listen(channel, record, settle);
    },
  });
}

/** Resolves once the story rendered or failed. */
export function readStoryOutcome(win: Pick<PreviewWindow, '__targus'>): Promise<PreviewOutcome> {
  return (
    win.__targus?.outcome ??
    Promise.resolve({ kind: 'error', message: 'the targus init script did not run in the page' })
  );
}

/** Whether the story waits for its play function. */
export function isPlaying(win: Pick<PreviewWindow, '__targus'>): boolean {
  return win.__targus?.playing ?? false;
}

/** The error the preview reported after the story had rendered, if it did. */
export function readLateError(win: Pick<PreviewWindow, '__targus'>): string | null {
  return win.__targus?.lateError ?? null;
}

/** Whether the preview got as far as having a story store, and did not fail to start. */
export function hasStarted({ __targus: record }: Pick<PreviewWindow, '__targus'>): boolean {
  return record?.previewError === null && record.store() !== undefined;
}

/** A story's raw parameters, as far as a capture reads them, or why they could not be read. */
export type StoryParametersRead =
  | {
      readonly found: true;
      readonly targus: unknown;
      readonly chromatic: unknown;
      /** `parameters.viewport.options`, which a mode's viewport can name. */
      readonly viewports: unknown;
    }
  | { readonly found: false; readonly message: string };

/** The preview's story store as soon as it has one, or why there will be none. */
export async function waitForStore(
  record: PreviewRecord | undefined,
): Promise<StoryStore | string> {
  while (record !== undefined) {
    // First, since a preview of Storybook 7 has a store even when it does not start.
    if (record.previewError !== null) return record.previewError;
    const store = record.store();
    if (store !== undefined) return store;
    if (record.renders > 0) break;
    await record.pause(10);
  }
  return 'cannot read story parameters: window.__STORYBOOK_PREVIEW__ has no story store';
}

/**
 * Read the story's parameters from the preview's story store, whether or not the story has
 * rendered, or ever will.
 */
export async function readStoryParameters(
  win: Pick<PreviewWindow, '__targus'>,
  whenReady: typeof waitForStore,
  storyId: string,
): Promise<StoryParametersRead> {
  const store = await whenReady(win.__targus);
  if (typeof store === 'string') return { found: false, message: store };
  /** Functions and other values that cannot leave the page are dropped. */
  const plain = (value: unknown): unknown => {
    const json = JSON.stringify(value) as string | undefined;
    return json === undefined ? null : JSON.parse(json);
  };
  try {
    const { parameters = {} } = await store.loadStory({ storyId });
    const viewport = (parameters.viewport ?? {}) as { options?: unknown; viewports?: unknown };
    return {
      found: true,
      targus: plain(parameters.targus),
      chromatic: plain(parameters.chromatic),
      // `options` since Storybook 9, `viewports` before it.
      viewports: plain(viewport.options ?? viewport.viewports),
    };
  } catch (error) {
    return { found: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Make sure the preview's globals are `wanted`, a mode's. The URL already set those it can carry;
 * when another one differs, all are set over the channel and the story renders again. Answers the
 * names Storybook did not take, which are those the project does not declare.
 */
export async function applyGlobals(
  win: Pick<PreviewWindow, '__targus' | '__STORYBOOK_ADDONS_CHANNEL__'>,
  wanted: Record<string, unknown>,
): Promise<string[]> {
  const record = win.__targus;
  const differing = (): string[] => {
    const store = record?.store();
    const current = (store?.userGlobals ?? store?.globals)?.get() ?? {};
    return Object.keys(wanted).filter(
      (name) => JSON.stringify(current[name]) !== JSON.stringify(wanted[name]),
    );
  };
  const channel = win.__STORYBOOK_ADDONS_CHANNEL__;
  if (record === undefined || channel === undefined || differing().length === 0) return differing();
  const before = record.renders;
  channel.emit('updateGlobals', { globals: wanted });
  while (record.renders === before && record.lateError === null) await record.pause(10);
  return differing();
}
