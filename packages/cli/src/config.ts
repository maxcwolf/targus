import { readFileSync } from 'node:fs';

import { TargusError } from '@targus/core';
import { z } from 'zod';

import { parseApiUrl } from './api-url.ts';
import { ciVariables, type CiEnv } from './run/ci-jobs.ts';
import { parseGitHubEvent, type GitHubEvent } from './run/github-event.ts';

/** The local `wrangler dev` Worker, used when neither `--api-url` nor `TARGUS_API_URL` is set. */
const defaultApiUrl = 'http://localhost:8787';

// The only file in this package allowed to read process.env (ESLint no-restricted-properties).
const EnvSchema = z.object({
  // Checked by parseApiUrl, and only when no --api-url overrides it.
  TARGUS_API_URL: z.string().optional(),
  TARGUS_TOKEN: z.string().optional(),
  /** `1` or `true` lets the token go to a server without https. */
  TARGUS_ALLOW_HTTP: z.string().optional(),
  /** The event a GitHub Actions job runs for, as a JSON file. */
  GITHUB_EVENT_PATH: z.string().optional(),
});

const optionalText = z.string().optional();
/** What `readCiJob` derives the branch, the pull request and the job from. */
const CiVariables = z.object(
  Object.fromEntries(ciVariables.map((name) => [name, optionalText])) as Record<
    (typeof ciVariables)[number],
    typeof optionalText
  >,
);

/** The GitHub Actions event in `file`. */
function readGitHubEvent(file: string | undefined): GitHubEvent {
  if (file === undefined || file === '') return {};
  try {
    return parseGitHubEvent(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    // A job in a container may not see the file. `commitUnderTest` says what to do without it.
    return {};
  }
}

/**
 * The project token, trimmed. A stray character inside it is refused here, without printing it:
 * `fetch` would refuse the header, which looks like a network failure and quotes the token.
 */
function readToken(value: string | undefined): string | undefined {
  const token = value?.trim();
  if (token === '') {
    throw new TargusError('unauthorized', 'TARGUS_TOKEN is empty: export the project token');
  }
  if (token !== undefined && !/^[\x21-\x7e]+$/.test(token)) {
    throw new TargusError(
      'unauthorized',
      'TARGUS_TOKEN has a space, a line break or another character no token has: copy it again',
    );
  }
  return token;
}

const isOn = (value: string | undefined): boolean =>
  ['1', 'true'].includes(value?.trim().toLowerCase() ?? '');

/** Flags that take the place of an environment variable. */
export interface ConfigOverrides {
  /** `--api-url`; wins over `TARGUS_API_URL`, which is then not read at all. */
  readonly apiUrl?: string | undefined;
}

export interface CliConfig {
  /** The validated, normalised API base URL: `--api-url`, else `TARGUS_API_URL`, else local. */
  readonly apiUrl: string;
  /** The project token. Only ever read from `TARGUS_TOKEN`, never a flag, so it stays out of logs. */
  readonly token: string | undefined;
  readonly ci: CiEnv;
}

/**
 * Validate the environment and the flags that override it. Called only when a command that needs
 * it runs, so `targus --help` works anywhere, and before any device work, so a bad API URL or an
 * empty token fails in a second rather than after the capture. Throws a TargusError naming the
 * flag or variable at fault.
 */
export function loadConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
  overrides: ConfigOverrides = {},
): CliConfig {
  // Every variable is an optional string, so this picks fields and cannot fail on a real env.
  const { TARGUS_API_URL, TARGUS_TOKEN, TARGUS_ALLOW_HTTP, GITHUB_EVENT_PATH } =
    EnvSchema.parse(env);
  const token = readToken(TARGUS_TOKEN);
  const allowHttp = isOn(TARGUS_ALLOW_HTTP);
  const apiUrl =
    overrides.apiUrl === undefined
      ? parseApiUrl(TARGUS_API_URL ?? defaultApiUrl, 'TARGUS_API_URL', { allowHttp })
      : parseApiUrl(overrides.apiUrl, '--api-url', { allowHttp });
  const ci = { ...CiVariables.parse(env), ...readGitHubEvent(GITHUB_EVENT_PATH) };
  return { apiUrl, token, ci };
}

/** The token of a command that talks to the API, which nothing starts without. */
export function requireToken({ token }: CliConfig): string {
  if (token !== undefined) return token;
  throw new TargusError('unauthorized', 'TARGUS_TOKEN is not set: export the project token');
}

/** `TARGUS_DEBUG=1` (or `true`) adds stack traces to error messages. Read apart from `loadConfig`. */
export function debugEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return isOn(env.TARGUS_DEBUG);
}

/**
 * The environment child processes inherit. Adapters add variables to it (for example
 * `SIMCTL_CHILD_*`) rather than replace it, so `xcrun` still finds the developer directory.
 */
export function inheritedEnv(): Readonly<Record<string, string | undefined>> {
  return process.env;
}

/** What the variables of the Android tools say. */
export interface AndroidEnv {
  /** `ANDROID_HOME`: where the SDK is. */
  readonly sdk: string | undefined;
  /** `ANDROID_SERIAL`: the device `adb` talks to when it is not told another. */
  readonly serial: string | undefined;
}

export function androidEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AndroidEnv {
  const set = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
  return { sdk: set(env.ANDROID_HOME), serial: set(env.ANDROID_SERIAL) };
}

/** The simulator and app the opt-in real-device test runs against, when both are set. */
export interface SimulatorTestTarget {
  readonly udid: string;
  readonly app: string;
}

export function simulatorTestTarget(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SimulatorTestTarget | null {
  const udid = env.TARGUS_SIMULATOR_UDID;
  const app = env.TARGUS_APP;
  return udid && app ? { udid, app } : null;
}
