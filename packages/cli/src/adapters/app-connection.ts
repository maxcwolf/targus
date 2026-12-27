import {
  AnimatingPayload,
  animatingEvent,
  animatingQueryEvent,
  captureReadyEvent,
  CaptureReadyPayload,
  captureStartEvent,
  DrawnSettingsPayload,
  inFrontEvent,
  nativeDialogEvent,
  settingsEvent,
  storyParametersEvent,
  surfaceEvent,
  SurfacePayload,
  surfaceQueryEvent,
  takeDownEvent,
  type StoryIndexEntry,
  type SurfaceRequest,
} from '@targus/core';
import { WebSocket, type RawData } from 'ws';

import { ChannelEvent, readStoryEvent, readStoryIndex } from './channel-events.ts';
import { StoryGlobals } from './story-globals.ts';
import { StoryTracker } from './story-tracker.ts';

/**
 * How often each connected app gets Storybook's `{ type: 'ping' }`. Storybook's
 * `WebsocketTransport` closes the socket with code 3008 after 20 s without a message (its 15 s
 * heartbeat interval plus 5 s latency), and the channel only speaks when it switches story, so
 * a story slower than that would drop the app and ADR 0021 would call it a crash. Storybook's
 * own server pings every 15 s; this leaves more room for a busy simulator.
 */
export const heartbeatIntervalMs = 10_000;
const ping = JSON.stringify({ type: 'ping' });

/** One app on the channel: its socket, its heartbeat and what it has said about its stories. */
export class AppConnection {
  readonly tracker = new StoryTracker();
  readonly globals = new StoryGlobals();
  /** The stories of the last index the app sent. */
  index: readonly StoryIndexEntry[] | undefined;
  /** The story that was selected when the app last said anything. */
  heardDuring: string | null = null;
  /** Whether the app has opened a native dialog, which stays until it is launched again. */
  dialogOpened = false;
  /** The app's answer to the last `askAnimating`, once it has come. */
  animating: boolean | undefined;
  /** What it has last drawn a story in; undefined until it says so, as an older app never does. */
  drawn: DrawnSettingsPayload | undefined;
  /** A story has set the appearance it is drawn in, and the app has not left that since. */
  isStoryAppearance = false;
  /** When it last came into another appearance, as `performance.now()` has it. */
  appearanceSince = -Infinity;
  /** Whether its `withTargus` does more for a capture than report stories; an older one does not. */
  supportsCapture = false;
  /** Whether its `withTargus` can measure a story, and lay it out higher (ADR 0071). */
  answersSurface = false;
  /** The app shows nothing in place of the story it was last told to show. */
  isTakenDown = false;
  /** Whether its `withTargus` says when the app is in front, as an older one does not. */
  private tellsFront = false;
  private isInFront = false;
  private surface: SurfacePayload | undefined;
  private surfaceRequests = 0;
  private selected: string | null = null;
  private pings = 0;
  private pongs = 0;

  constructor(
    private readonly socket: WebSocket,
    listeners: { readonly onChange: () => void; readonly onClose: () => void },
  ) {
    const heartbeat = setInterval(() => {
      this.ping();
    }, heartbeatIntervalMs);
    socket.on('close', () => {
      clearInterval(heartbeat);
      listeners.onClose();
    });
    // Without a listener a malformed frame is an uncaught exception, which would end the CLI.
    socket.on('error', () => {
      socket.terminate();
    });
    socket.on('message', (data) => {
      this.receive(data);
      listeners.onChange();
    });
  }

  /** The appearance that the story on screen has set for the app; null when it has set none. */
  get ownAppearance(): string | null {
    return this.drawn?.ownAppearance === true ? this.drawn.appearance : null;
  }

  /** Whether the app has yet to come to the front: until then the screen shows something else. */
  get isBehind(): boolean {
    return this.tellsFront && !this.isInFront;
  }

  /** Whether the app is known to run `withTargus`. */
  get decorated(): boolean {
    return this.supportsCapture || this.tracker.decorated;
  }

  /**
   * Whether `storyId` is on screen because it was selected: the app may have opened it by itself,
   * or drawn another one since.
   */
  shows(storyId: string): boolean {
    return (
      this.selected === storyId &&
      !this.isTakenDown &&
      this.tracker.shown(storyId).kind !== 'replaced'
    );
  }

  /** Whether `storyId` is on screen as above, and has failed. */
  showsFailed(storyId: string): boolean {
    return this.shows(storyId) && this.tracker.outcomeOf(storyId).kind === 'error';
  }

  requestIndex(): void {
    this.send('RN_GET_INDEX', []);
  }

  select(storyId: string): void {
    this.selected = storyId;
    // Storybook does nothing for the story it shows, which keeps the appearance it has set.
    if (this.tracker.onScreen !== storyId) this.startAnew();
    this.tracker.select(storyId);
    this.send('setCurrentStory', [{ storyId }]);
  }

  /** Change Storybook globals. It renders the story on screen again, without its play function. */
  updateGlobals(globals: Readonly<Record<string, unknown>>): void {
    this.startAnew();
    if (this.tracker.onScreen !== null) this.tracker.rerender(this.tracker.onScreen);
    this.send('updateGlobals', [{ globals }]);
  }

  /**
   * Run the play function of the story on screen, which was just mounted anew. An older `withTargus`
   * never mounts one anew for `forceRemount`.
   */
  play(storyId: string): void {
    this.tracker.remount(storyId, { keepsMount: true });
    this.send('forceRemount', [{ storyId, keepsMount: true }]);
  }

  /**
   * Render the story on screen from the start, play function included. `withTargus` gives one that
   * has thrown another chance then.
   */
  replay(storyId: string): void {
    this.startAnew();
    this.tracker.remount(storyId, { keepsMount: false });
    this.send('forceRemount', [{ storyId }]);
  }

  /** Have the app show nothing until a story is selected or rendered again. */
  takeDown(): void {
    this.startAnew();
    this.isTakenDown = true;
    this.send(takeDownEvent, []);
  }

  /** Tell the app that its stories are being captured. */
  startCapture(): void {
    this.send(captureStartEvent, []);
  }

  askAnimating(): void {
    this.animating = undefined;
    this.send(animatingQueryEvent, []);
  }

  /** Ask the app to lay a story out; the returned function gives its answer once it has come. */
  askSurface(storyId: string, request: SurfaceRequest): () => SurfacePayload['answer'] | undefined {
    this.surfaceRequests += 1;
    const requestId = this.surfaceRequests;
    this.send(surfaceQueryEvent, [{ requestId, storyId, ...request }]);
    return () => (this.surface?.requestId === requestId ? this.surface.answer : undefined);
  }

  /**
   * Ping the app; the returned function says whether it has answered. Storybook answers from
   * JavaScript, so an answer means that whatever was running when the ping arrived has finished.
   */
  ping(): () => boolean {
    this.pings += 1;
    const sent = this.pings;
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(ping);
    return () => this.pongs >= sent;
  }

  terminate(): void {
    this.socket.terminate();
  }

  /** The app takes back the appearance a story has set, so what it last said of that is over. */
  private startAnew(): void {
    this.isTakenDown = false;
    if (this.drawn !== undefined) this.drawn = { ...this.drawn, ownAppearance: false };
  }

  private send(type: string, args: readonly unknown[]): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type, args }));
  }

  private receive(data: RawData): void {
    this.heardDuring = this.selected;
    const event = parseEvent(data);
    if (event === null) return;
    this.observe(event);
    this.globals.observe(event);
    this.index = readStoryIndex(event) ?? this.index;
    const storyEvent = readStoryEvent(event);
    if (storyEvent?.kind === 'remounting') this.startAnew();
    if (storyEvent !== null) this.tracker.observe(storyEvent);
  }

  /** What the app says of itself, and not of a story. */
  private observe(event: ChannelEvent): void {
    if (event.type === 'pong') this.pongs += 1;
    this.observeStart(event);
    if (event.type === nativeDialogEvent) this.dialogOpened = true;
    if (event.type === animatingEvent) {
      this.animating = AnimatingPayload.safeParse(event.args[0]).data?.animating;
    }
    if (event.type === settingsEvent) {
      this.observeDrawn(DrawnSettingsPayload.safeParse(event.args[0]).data);
    }
    if (event.type === storyParametersEvent) this.answersSurface = saysSurface(event.args[0]);
    if (event.type === surfaceEvent) this.surface = SurfacePayload.safeParse(event.args[0]).data;
  }

  /** What it says once, when it starts to be captured. */
  private observeStart({ type, args }: ChannelEvent): void {
    if (type === inFrontEvent) this.isInFront = true;
    if (type !== captureReadyEvent) return;
    this.supportsCapture = true;
    this.tellsFront = CaptureReadyPayload.safeParse(args[0]).data?.tellsFront === true;
  }

  private observeDrawn(drawn: DrawnSettingsPayload | undefined): void {
    if (drawn === undefined) return;
    const isOther = this.drawn !== undefined && this.drawn.appearance !== drawn.appearance;
    if (isOther) this.appearanceSince = performance.now();
    this.isStoryAppearance = drawn.ownAppearance === true || (this.isStoryAppearance && !isOther);
    this.drawn = drawn;
  }
}

/** Whether a story's report says that the app answers `askSurface`; an older one does not. */
function saysSurface(report: unknown): boolean {
  return typeof report === 'object' && report !== null && Reflect.get(report, 'surface') === true;
}

function parseEvent(data: RawData): ChannelEvent | null {
  try {
    return ChannelEvent.safeParse(JSON.parse(rawText(data))).data ?? null;
  } catch {
    return null;
  }
}

function rawText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data)).toString('utf8');
  return data.toString('utf8');
}
