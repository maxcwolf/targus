import {
  createElement,
  useEffect,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react';

import {
  beforeReport,
  isCapturing,
  mountKey,
  resizeStory,
  supportCapture,
} from './capture-support.ts';
import { watchColorScheme } from './color-scheme.ts';
import { SettingsReporter, settingsEvent, type DrawnSettings } from './drawn-settings.ts';
import { TargusErrorBoundary, type StoryErrorReport } from './error-boundary.ts';
import { withStoryScheme } from './story-scheme.ts';
import { StoryTree } from './story-tree.ts';
import { answerSurface } from './surface.ts';

/** Channel event the CLI listens for to record a story as an error (ADR 0008). */
export const storyErrorEvent = 'targus/storyError';

/**
 * Channel event the decorator emits once a story has committed, carrying its raw capture
 * parameters for the CLI to validate and apply (ADR 0022).
 */
export const storyParametersEvent = 'targus/storyParameters';

/**
 * A story's raw `parameters.targus`, and the `parameters.chromatic` the CLI falls back to. Each is
 * forwarded as the story set it, and left out when the story sets none: Storybook's channel
 * serialises with telejson, which would send an `undefined` value as the string `_undefined_`.
 */
interface RawParameters {
  readonly targus?: unknown;
  readonly chromatic?: unknown;
}

/** The `targus/storyParameters` payload. */
export interface StoryParametersReport extends RawParameters {
  readonly storyId: string;
  /** How many of its remote images failed, or took too long; left out when none did. */
  readonly missingImages?: number;
  /** The app answers when the CLI asks how much of the story is hidden (ADR 0071). */
  readonly surface?: true;
}

/** Sends one event to the CLI over the Storybook channel. */
export interface TargusEmit {
  (event: typeof storyErrorEvent, report: StoryErrorReport & RawParameters): void;
  (event: typeof storyParametersEvent, report: StoryParametersReport): void;
}

/** The part of Storybook's decorator context the decorator reads. */
export interface TargusStoryContext {
  readonly id: string;
  /** The story's merged Storybook parameters. */
  readonly parameters?: unknown;
  /** The Storybook globals the story is rendered with. */
  readonly globals?: unknown;
}

interface ParametersReporterProps {
  readonly storyId: string;
  readonly parameters: unknown;
  readonly emit: TargusEmit;
  readonly answersSurface: boolean;
  readonly children: ReactNode;
}

/**
 * Reports the story's parameters after it commits. Storybook RN emits `storyRendered` before
 * React renders the story, so this effect is the first signal that the story is on screen. It
 * sits inside the error boundary: a story that throws while rendering never commits it, so the
 * app sends only `targus/storyError` for that story. During a capture the report waits for the
 * story's remote images.
 */
function ParametersReporter(props: ParametersReporterProps) {
  const { storyId, parameters, emit, answersSurface, children } = props;
  const { targus, chromatic } = rawParameters(parameters);
  useEffect(() => {
    let isMounted = true;
    const report = (missingImages: number): void => {
      if (!isMounted) return;
      emit(storyParametersEvent, {
        storyId,
        ...rawParameters({ targus, chromatic }),
        ...(missingImages === 0 ? {} : { missingImages }),
        ...(answersSurface ? { surface: true } : {}),
      });
    };
    const wait = beforeReport(storyId);
    if (wait === null) report(0);
    else void wait.then(report);
    return () => {
      isMounted = false;
    };
  }, [emit, storyId, targus, chromatic, answersSurface]);
  return children;
}

function rawParameters(parameters: unknown): RawParameters {
  if (typeof parameters !== 'object' || parameters === null) return {};
  const targus: unknown = Reflect.get(parameters, 'targus');
  const chromatic: unknown = Reflect.get(parameters, 'chromatic');
  return {
    ...(targus === undefined ? {} : { targus }),
    ...(chromatic === undefined ? {} : { chromatic }),
  };
}

/** A Storybook decorator: `decorators: [withTargus]` in `.rnstorybook/preview.tsx`. */
export type TargusDecorator = (Story: ComponentType, context: TargusStoryContext) => ReactElement;

export interface WithTargusOptions {
  readonly emit: TargusEmit;
  /** Whether the app also answers `answerSurface`'s question. Default false. */
  readonly answersSurface?: boolean;
}

/**
 * Build the decorator around an `emit` function. It wraps each story in `TargusErrorBoundary`,
 * reports render errors as `targus/storyError`, and reports the capture parameters as
 * `targus/storyParameters` once the story commits without a render error. The error carries them
 * too, so a story that cannot render can still be skipped. The story sits in a
 * `StoryTree`, where a play function's `onDevice` actions find it (ADR 0047).
 */
export function createWithTargus({
  emit,
  answersSurface = false,
}: WithTargusOptions): TargusDecorator {
  return (Story, context) =>
    createElement(TargusErrorBoundary, {
      key: mountKey(context.globals),
      storyId: context.id,
      report: (report) => {
        emit(storyErrorEvent, { ...report, ...rawParameters(context.parameters) });
      },
      children: createElement(ParametersReporter, {
        storyId: context.id,
        parameters: context.parameters,
        emit,
        answersSurface,
        children: createElement(StoryTree, {
          storyId: context.id,
          children: createElement(Story),
        }),
      }),
    });
}

/** The subset of a Storybook channel the decorator uses. */
export interface TargusChannel {
  emit(event: string, ...args: unknown[]): void;
  /** During a capture the decorator also answers the CLI's questions. */
  on?(event: string, listener: (payload?: unknown) => void): void;
}

/** Returns the live Storybook channel, or `undefined` when Storybook is not running. */
export type ChannelResolver = () => TargusChannel | undefined;

/**
 * The store behind `addons` from `storybook/internal/preview-api`. Storybook keeps that singleton
 * on `globalThis` under this key, and `addons.getChannel()` returns the websocket channel once
 * Storybook RN has installed it. Reading the global instead of importing the module keeps this
 * package free of a hard Storybook dependency and resolvable in Metro and in Node tests alike.
 */
const addonsStoreKey = '__STORYBOOK_ADDONS_PREVIEW';

export const resolveStorybookChannel: ChannelResolver = () => {
  const store: unknown = Reflect.get(globalThis, addonsStoreKey);
  if (!hasMethod(store, 'getChannel')) return undefined;
  const channel: unknown = store.getChannel();
  return hasMethod(channel, 'emit') ? channel : undefined;
};

/** An `emit` that looks the channel up at report time, so a late channel swap is honoured. */
export function createChannelEmit(resolve: ChannelResolver = resolveStorybookChannel): TargusEmit {
  return (event: string, report: unknown) => {
    resolve()?.emit(event, report);
  };
}

const decorate = createWithTargus({ emit: createChannelEmit(), answersSurface: true });

const reportSettings = (settings: DrawnSettings): void => {
  resolveStorybookChannel()?.emit(settingsEvent, settings);
};

const onResize = (storyId: string): void => {
  resizeStory(storyId, resolveStorybookChannel);
};

// At once, and not with the first story: `preview.tsx` may set the appearance of the app itself.
if (isCapturing()) watchColorScheme();

/** The decorator projects register. It reports through Storybook's own channel. */
export const withTargus: TargusDecorator = (Story, context) => {
  supportCapture(context.id, resolveStorybookChannel);
  answerSurface(resolveStorybookChannel);
  const story = decorate(Story, context);
  return isCapturing()
    ? createElement(SettingsReporter, {
        storyId: context.id,
        mountKey: story.key,
        report: reportSettings,
        onRemount: onResize,
        children: withStoryScheme(`${context.id} ${story.key ?? ''}`, story),
      })
    : story;
};

function hasMethod<K extends string>(
  value: unknown,
  key: K,
): value is Record<K, (...args: unknown[]) => unknown> {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, key) === 'function'
  );
}
