import type { StoryIndexEntry } from '@targus/core';
import { WebSocket, type RawData } from 'ws';

import { ChannelEvent, readStoryEvent, readStoryIndex } from './channel-events.ts';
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
  /** The stories of the last index the app sent. */
  index: readonly StoryIndexEntry[] | undefined;
  /** Pings sent since the app last said anything. */
  silentPings = 0;
  /** The story that was selected when the app last said anything. */
  heardDuring: string | null = null;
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

  requestIndex(): void {
    this.send('RN_GET_INDEX', []);
  }

  select(storyId: string): void {
    this.selected = storyId;
    this.tracker.select(storyId);
    this.send('setCurrentStory', [{ storyId }]);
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
    if (event.type === 'pong') this.pongs += 1;
    this.index = readStoryIndex(event) ?? this.index;
    const storyEvent = readStoryEvent(event);
    if (storyEvent !== null) this.tracker.observe(storyEvent);
  }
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
