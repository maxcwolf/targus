import type { CaptureMode, StoryCaptureParameters, StoryIndexEntry } from '@targus/core';

import { emptyResult, failRepeated, type CaptureResult } from './capture-result.ts';
import { captureSettings } from './capture-settings.ts';
import type { LaterSession } from './device-session.ts';
import { extraSettings } from './device-variants.ts';
import {
  elapsedMs,
  failedCapture,
  select,
  selecting,
  shootStory,
  type CaptureStoryInput,
  type Selecting,
} from './shoot-story.ts';

export { elapsedMs } from './shoot-story.ts';
export type { CaptureDevice, CaptureOptions, CaptureStoryInput } from './shoot-story.ts';

/** The modes to capture a story in, or `null` for one default capture. */
function modesOf(
  input: CaptureStoryInput,
  parameters: StoryCaptureParameters | undefined,
): readonly CaptureMode[] | null {
  return input.channel.supportsModes === true ? (parameters?.modes ?? null) : null;
}

/** A capture that worked, then one for each of the story's extra settings on a device. */
async function withSettings(
  input: CaptureStoryInput,
  at: Pick<Selecting, 'story' | 'mode'>,
  { result, parameters }: Captured,
): Promise<CaptureResult[]> {
  const { device } = input;
  if (device === undefined || result.error !== null) return [result];
  if (device.session === undefined) {
    return [result, ...(await captureSettings(input, device, at, parameters))];
  }
  if (device.session.kind === 'first') {
    for (const settings of extraSettings(parameters, device)) {
      device.session.defer({ ...at, settings });
    }
  }
  return [result];
}

/**
 * Capture one story, or `skipped` when its `parameters.targus.skip` is set. Its
 * `parameters.targus.delay` replaces `settleMs` as the wait before the first screenshot. A story
 * with modes, on a channel that supports them, is captured once per mode, each its own variant;
 * any other once as `default`. On a device, the appearances and text sizes it asks for are added
 * to each of those.
 */
export async function captureStory(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
): Promise<CaptureResult[] | 'skipped'> {
  if (input.device?.session?.kind === 'later') {
    return captureLater(input, story, input.device.session);
  }
  const first = await captureSelection(input, story, null);
  if (first === 'skipped') return 'skipped';
  const { modes } = first;
  if (modes === null) return first.results;
  if (modes.length === 0) return 'skipped';
  const results: CaptureResult[] = [];
  for (const mode of modes) {
    const captured = await captureSelection(input, story, mode);
    if (captured !== 'skipped') results.push(...captured.results);
  }
  return failRepeated(results);
}

/** The variants of `story` that wait for this session. Each has a result, whatever happens. */
async function captureLater(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  session: LaterSession,
): Promise<CaptureResult[]> {
  const results: CaptureResult[] = [];
  for (const mode of session.modesOf(story.id)) {
    const captured = await captureSelection(input, story, mode);
    if (captured !== 'skipped' && captured.results.length > 0) results.push(...captured.results);
    else {
      const error = new Error('the story has other parameters than in the default settings');
      results.push(failedCapture(input, selecting(input, story, mode), error, 0));
    }
  }
  return results;
}

/** What one selection came to. */
interface CapturedSelection {
  readonly results: CaptureResult[];
  /** The modes to capture the story in instead; null when it was captured as it was selected. */
  readonly modes: readonly CaptureMode[] | null;
}

/**
 * Select the story in `mode` and capture it there in each of its settings. A native dialog that an
 * earlier selection opened lies over this one, and nothing but a new start of the app closes it
 * (ADR 0062). One that opens now may still be the late doing of an earlier story, unless the app is
 * new, so the story is then captured again in a new one (ADR 0065).
 */
async function captureSelection(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Promise<CapturedSelection | 'skipped'> {
  for (;;) {
    await closeDialog(input);
    const isOwnDialog = input.device?.app.takeFresh() ?? true;
    const captured = await selectAndShoot(input, story, mode);
    if (captured === 'skipped') return 'skipped';
    // The default selection only reads the modes; each mode is then captured on its own.
    const modes = mode === null ? modesOf(input, captured.parameters) : null;
    if (modes !== null) return { results: [], modes };
    const results = await withSettings(input, { story, mode }, captured);
    if (isOwnDialog || input.channel.dialogOpened !== true) return { results, modes: null };
  }
}

interface Captured {
  readonly result: CaptureResult;
  readonly parameters?: StoryCaptureParameters;
}

async function closeDialog({ channel, device }: CaptureStoryInput): Promise<void> {
  if (channel.dialogOpened === true) await device?.app.relaunch(', to close a native dialog');
}

/** Select the story (in `mode`, if any), then settle and screenshot it. */
async function selectAndShoot(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Promise<Captured | 'skipped'> {
  const at = selecting(input, story, mode);
  let renderMs: number | null = null;
  try {
    const selection = await select(input, story.id, mode);
    renderMs = elapsedMs(input.clock, at.started);
    if (selection.kind === 'error') {
      return { result: failedCapture(input, at, selection.message, renderMs) };
    }
    const { parameters } = selection;
    if (parameters?.skip === true) return 'skipped';
    const withParameters = parameters ? { parameters } : {};
    if (mode === null && modesOf(input, parameters) !== null) {
      return { result: emptyResult(story), ...withParameters };
    }
    return { result: await shootStory(input, at, parameters, renderMs), ...withParameters };
  } catch (error) {
    const ms = renderMs ?? elapsedMs(input.clock, at.started);
    return { result: failedCapture(input, at, error, ms) };
  }
}
