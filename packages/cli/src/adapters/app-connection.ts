import {
  AnimatingPayload,
  animatingEvent,
  animatingQueryEvent,
  captureReadyEvent,
  captureStartEvent,
  DrawnSettingsPayload,
  nativeDialogEvent,
  settingsEvent,
  storyParametersEvent,
  surfaceEvent,
  SurfacePayload,
  surfaceQueryEvent,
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
  /** Pings sent since the app last said anything. */
  silentPings = 0;
  /** The story that was selected when the app last said anything. */
  heardDuring: string | null = null;
  /** Whether the app has opened a native dialog, which stays until it is launched again. */
  dialogOpened = false;
  /** The app's answer to the last `askAnimating`, once it has come. */
  animating: boolean | undefined;
  /** What it has last drawn a story in; undefined until it says so, as an older app never does. */
  drawn: DrawnSettingsPayload | undefined;
  /** Whether its `withTargus` does more for a capture than report stories; an older one does not. */
  supportsCapture = false;
  /** Whether its `withTargus` can measure a story, and lay it out higher (ADR 0071). */
  answersSurface = false;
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
      this.silentPings += 1;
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

  /** Whether the app is known to run `withTargus`. */
  get decorated(): boolean {
    return this.supportsCapture || this.tracker.decorated;
  }

  /**
   * Whether `storyId` is on screen because it was selected: the app may have opened it by itself,
   * or drawn another one since.
   */
  shows(storyId: string): boolean {
    return this.selected === storyId && this.tracker.shown(storyId).kind !== 'replaced';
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
    this.tracker.select(storyId);
    this.send('setCurrentStory', [{ storyId }]);
  }

  /** Change Storybook globals. It renders the story on screen again, without its play function. */
  updateGlobals(globals: Readonly<Record<string, unknown>>): void {
    if (this.tracker.onScreen !== null) this.tracker.rerender(this.tracker.onScreen);
    this.send('updateGlobals', [{ globals }]);
  }

  /**
   * Render the story on screen from the start, play function included. `withTargus` gives one that
   * has thrown another chance then.
   */
  replay(storyId: string): void {
    this.tracker.rerender(storyId);
    this.send('forceRemount', [{ storyId }]);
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

  private send(type: string, args: readonly unknown[]): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type, args }));
  }

  private receive(data: RawData): void {
    this.silentPings = 0;
    this.heardDuring = this.selected;
    const event = parseEvent(data);
    if (event === null) return;
    this.observe(event);
    this.globals.observe(event);
    this.index = readStoryIndex(event) ?? this.index;
    const storyEvent = readStoryEvent(event);
    if (storyEvent !== null) this.tracker.observe(storyEvent);
  }

  /** What the app says of itself, and not of a story. */
  private observe(event: ChannelEvent): void {
    if (event.type === 'pong') this.pongs += 1;
    if (event.type === captureReadyEvent) this.supportsCapture = true;
    if (event.type === nativeDialogEvent) this.dialogOpened = true;
    if (event.type === animatingEvent) {
      this.animating = AnimatingPayload.safeParse(event.args[0]).data?.animating;
    }
    if (event.type === settingsEvent) {
      this.drawn = DrawnSettingsPayload.safeParse(event.args[0]).data ?? this.drawn;
    }
    if (event.type === storyParametersEvent) this.answersSurface = saysSurface(event.args[0]);
    if (event.type === surfaceEvent) this.surface = SurfacePayload.safeParse(event.args[0]).data;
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
