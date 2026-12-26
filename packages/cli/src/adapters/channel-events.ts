import {
  parseCaptureParameters,
  StoryParametersPayload,
  storyParametersEvent,
  type ParsedStoryParameters,
  type RawCaptureParameters,
  type StoryIndexEntry,
} from '@targus/core';
import { z } from 'zod';

import { withDeviceModes, withoutWebKeys } from './device-parameters.ts';

/** One message on the Storybook channel: plain JSON `{ type, args }` (ADR 0008). */
export const ChannelEvent = z.object({ type: z.string(), args: z.array(z.unknown()).default([]) });
export type ChannelEvent = z.infer<typeof ChannelEvent>;

/** How Storybook answered a selection: it rendered the story, or the story was already shown. */
export type RenderSignal = 'rendered' | 'unchanged';

/** What the app said about a story, read from one channel event (ADR 0057). */
export type StoryEvent =
  /** The app's own start-up selection: until it, a selection of ours would be overridden. */
  | { readonly kind: 'opened'; readonly storyId: string }
  | { readonly kind: 'selected'; readonly storyId: string }
  /** The story's parameters, sent before it renders. */
  | {
      readonly kind: 'prepared';
      readonly storyId: string;
      readonly parameters: ParsedStoryParameters;
    }
  | { readonly kind: 'signal'; readonly storyId: string; readonly signal: RenderSignal }
  | { readonly kind: 'phase'; readonly storyId: string; readonly phase: string }
  /** An exception with no story id: the `errored` phase that follows names its story. */
  | { readonly kind: 'threw'; readonly message: string }
  /** A play function's exception, with no story id: the `errored` phase before it names it. */
  | { readonly kind: 'playThrew'; readonly message: string }
  | { readonly kind: 'missing'; readonly storyId: string }
  /** `withTargus` committed the story, so it is on screen. */
  | {
      readonly kind: 'mounted';
      readonly storyId: string;
      readonly parameters: ParsedStoryParameters;
    }
  /** `withTargus` caught the story throwing. */
  | {
      readonly kind: 'crashed';
      readonly storyId: string;
      readonly message: string;
      readonly parameters: ParsedStoryParameters;
    };

const StoryIdPayload = z.object({ storyId: z.string() });
const PreparedPayload = z.object({
  id: z.string(),
  parameters: z.object({ targus: z.unknown(), chromatic: z.unknown() }).partial(),
});
const StoryErrorPayload = StoryParametersPayload.extend({ message: z.string() });
const RenderPhasePayload = z.object({ storyId: z.string(), newPhase: z.string() });
const ThrownPayload = z.object({ message: z.string().min(1) });
const ErroredPayload = z.object({ title: z.string(), description: z.string().optional() });

/**
 * Storybook's channel serialises with telejson, which has no `undefined` and sends it as this
 * string instead (an app on an older decorator sends `targus: undefined` for every story that
 * sets no parameters). Put the value back before validating.
 */
export const telejsonUndefined = '_undefined_';

/**
 * What telejson sends for an object or array it has sent before in the same message, such as a
 * constant that two parameters share: this, then the JSON path of the first one.
 */
const telejsonDuplicate = '_duplicate_';

/** How many references are followed one inside the other; only a circular value has more. */
const maxReferences = 5;

/** The value in `payload`, a message's first argument, that a telejson reference stands for. */
function referenced(reference: string, payload: unknown): unknown {
  const path = z.array(z.string()).safeParse(parseJson(reference.slice(telejsonDuplicate.length)));
  // The path starts at the message: `args`, then `0`.
  return path.data?.slice(2).reduce<unknown>((value, key) => {
    return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  }, payload);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function fromTelejson(value: unknown, payload: unknown, references = 0): unknown {
  if (value === telejsonUndefined) return undefined;
  if (typeof value === 'string' && value.startsWith(telejsonDuplicate)) {
    if (references === maxReferences) return undefined;
    return fromTelejson(referenced(value, payload), payload, references + 1);
  }
  const decode = (item: unknown): unknown => fromTelejson(item, payload, references);
  if (Array.isArray(value)) return value.map(decode);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
}

/** The first argument of a message, as it was before Storybook serialised it. */
export function decodedPayload({ args: [payload] }: ChannelEvent): unknown {
  return fromTelejson(payload, payload);
}

/** The capture parameters in `raw`, which was read from `payload`. */
function parametersOf(raw: RawCaptureParameters, payload: unknown): ParsedStoryParameters {
  return parseCaptureParameters({
    targus: withDeviceModes(fromTelejson(raw.targus, payload)),
    chromatic: withoutWebKeys(fromTelejson(raw.chromatic, payload)),
  });
}

/** Storybook sends a story id as a string or as `{ storyId }`. */
function storyIdOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const parsed = StoryIdPayload.safeParse(value);
  return parsed.success ? parsed.data.storyId : null;
}

type Read = (payload: unknown) => StoryEvent | null;

/** An event that carries nothing but a story id. */
function withStoryId(build: (storyId: string) => StoryEvent): Read {
  return (payload) => {
    const storyId = storyIdOf(payload);
    return storyId === null ? null : build(storyId);
  };
}

function readPrepared(payload: unknown): StoryEvent | null {
  const story = PreparedPayload.safeParse(payload);
  if (!story.success) return null;
  const { id, parameters } = story.data;
  const { targus, chromatic } = parameters;
  return {
    kind: 'prepared',
    storyId: id,
    parameters: parametersOf({ targus, chromatic }, payload),
  };
}

function readPhase(payload: unknown): StoryEvent | null {
  const phase = RenderPhasePayload.safeParse(payload);
  if (!phase.success) return null;
  return { kind: 'phase', storyId: phase.data.storyId, phase: phase.data.newPhase };
}

function thrownMessage(payload: unknown): string {
  const thrown = ThrownPayload.safeParse(payload);
  return thrown.success ? thrown.data.message : 'it threw without a message';
}

function readErrored(payload: unknown): StoryEvent {
  const errored = ErroredPayload.safeParse(payload);
  if (!errored.success) return { kind: 'threw', message: thrownMessage(payload) };
  const { title, description } = errored.data;
  return { kind: 'threw', message: description ? `${title}: ${description}` : title };
}

function readMounted(payload: unknown): StoryEvent | null {
  const story = StoryParametersPayload.safeParse(payload);
  if (!story.success) return null;
  return {
    kind: 'mounted',
    storyId: story.data.storyId,
    parameters: parametersOf(story.data, payload),
  };
}

function readCrashed(payload: unknown): StoryEvent | null {
  const story = StoryErrorPayload.safeParse(payload);
  if (!story.success) return null;
  const { storyId, message } = story.data;
  return { kind: 'crashed', storyId, message, parameters: parametersOf(story.data, payload) };
}

const readers = new Map<string, Read>([
  ['storySpecified', withStoryId((storyId) => ({ kind: 'opened', storyId }))],
  ['currentStoryWasSet', withStoryId((storyId) => ({ kind: 'selected', storyId }))],
  ['storyPrepared', readPrepared],
  ['storyRendered', withStoryId((storyId) => ({ kind: 'signal', storyId, signal: 'rendered' }))],
  ['storyUnchanged', withStoryId((storyId) => ({ kind: 'signal', storyId, signal: 'unchanged' }))],
  ['storyRenderPhaseChanged', readPhase],
  ['storyThrewException', (payload) => ({ kind: 'threw', message: thrownMessage(payload) })],
  ['storyErrored', readErrored],
  ['storyMissing', withStoryId((storyId) => ({ kind: 'missing', storyId }))],
  [
    'playFunctionThrewException',
    (payload) => ({ kind: 'playThrew', message: thrownMessage(payload) }),
  ],
  [storyParametersEvent, readMounted],
  ['targus/storyError', readCrashed],
]);

/** What `event` says about a story, or null when it says nothing the capture needs. */
export function readStoryEvent(event: ChannelEvent): StoryEvent | null {
  return readers.get(event.type)?.(event.args[0]) ?? null;
}

const IndexResponse = z.object({
  index: z.object({
    entries: z.record(
      z.string(),
      z.object({
        id: z.string(),
        title: z.string(),
        name: z.string(),
        type: z.string(),
        importPath: z.string().optional(),
      }),
    ),
  }),
});

/** The stories of the app's answer to `RN_GET_INDEX`, or null when `event` is something else. */
export function readStoryIndex(event: ChannelEvent): readonly StoryIndexEntry[] | null {
  if (event.type !== 'RN_GET_INDEX_RESPONSE') return null;
  const parsed = IndexResponse.safeParse(event.args[0]);
  if (!parsed.success) return null;
  return Object.values(parsed.data.index.entries)
    .filter((entry) => entry.type === 'story')
    .map(({ id, title, name, importPath }) => ({ id, title, name, importPath }));
}
