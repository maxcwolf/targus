/** How long a channel waits for its app. */
export interface ChannelTimeouts {
  /** How long `getIndex` waits for the app to connect, to answer and to open its first story. */
  readonly connectTimeoutMs: number;
  readonly reportGraceMs?: number;
  /** Where a warning goes; stderr by default. */
  readonly warn?: (line: string) => void;
}

export interface WsStorybookChannelOptions extends ChannelTimeouts {
  /** Port the app connects to; Storybook RN defaults to 7007. Pass 0 for any free port. */
  readonly port: number;
  /** Address to listen on; without one, only this machine can connect. */
  readonly host?: string | undefined;
}
