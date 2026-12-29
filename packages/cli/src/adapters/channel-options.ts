/** How long a selection waits after `storyRendered` for a decorator nobody has seen yet. */
export const defaultReportGraceMs = 1000;

/** How long iOS fades an app from light to dark mode, or back, after the app has heard of it. */
export const defaultFadeMs = 500;

/**
 * How long an app that did not finish a story in time gets to answer a ping. With the default
 * `--render-timeout` a story that blocks JavaScript for less than 20 s fails alone (ADR 0057).
 */
export const defaultHangGraceMs = 10_000;

/** How long a channel waits for its app. */
export interface ChannelTimeouts {
  /** How long `getIndex` waits for the app to connect, to answer and to open its first story. */
  readonly connectTimeoutMs: number;
  readonly reportGraceMs?: number;
  readonly fadeMs?: number;
  readonly hangGraceMs?: number;
  /** Where a warning goes; stderr by default. */
  readonly warn?: (line: string) => void;
}

export interface WsStorybookChannelOptions extends ChannelTimeouts {
  /** Port the app connects to; Storybook RN defaults to 7007. Pass 0 for any free port. */
  readonly port: number;
  /** Address to listen on; without one, only this machine can connect. */
  readonly host?: string | undefined;
}
