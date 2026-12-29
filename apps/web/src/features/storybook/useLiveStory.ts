import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';

import { type ArgRow, argRows } from './arg-controls.ts';
import {
  type PreviewEvent,
  previewRequest,
  type PreviewRequests,
  readPreviewEvent,
} from './channel.ts';
import { type Preview, type PreviewFrame, usePreview, viewModeOf } from './usePreview.ts';
import type { PublishedStorybook, StorybookEntry } from './usePublishedStorybook.ts';

/** How long a preview may take to say anything, on a slow connection too. */
const answerWithinMs = 20_000;

/** How long one that has spoken before may take to say that it is still there. */
const confirmWithinMs = 3000;

export interface LiveStory {
  readonly frame: RefObject<HTMLIFrameElement | null>;
  readonly preview: Preview;
  /** The Storybook in the iframe. A newer one, or a newer link to it, waits for the next load. */
  readonly storybook: PublishedStorybook;
  /**
   * `silent`: the preview has not said a word in all the time it was given. `gone`: another page
   * has taken its place, which a story can bring about with a form or a script.
   */
  readonly phase: 'starting' | 'running' | 'silent' | 'gone';
  /** The args of the story on screen; undefined until the preview has told them. */
  readonly args: readonly ArgRow[] | undefined;
  readonly setArg: (name: string, value: unknown) => void;
  readonly resetArgs: () => void;
  /** The iframe has loaded a page. */
  readonly onLoad: () => void;
}

type Prepared = Extract<PreviewEvent, { kind: 'prepared' }>;

/** Calls `onEvent` with what the preview in `frame` says, and with nothing anybody else does. */
function usePreviewEvents(
  frame: RefObject<HTMLIFrameElement | null>,
  onEvent: (event: PreviewEvent) => void,
): void {
  useEffect(() => {
    const onMessage = (message: MessageEvent<unknown>): void => {
      // The sandbox gives the preview an origin of its own, which reads "null" (ADR 0052). Any
      // sandboxed page has that one, so the window it came from is what tells ours.
      const preview = frame.current?.contentWindow;
      if (!preview || message.source !== preview || message.origin !== 'null') return;
      const event = readPreviewEvent(message.data);
      if (event !== undefined) onEvent(event);
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, [frame, onEvent]);
}

/** What the preview has told of its story, and which load of it that was. */
interface Heard {
  readonly key: string;
  readonly prepared?: Prepared;
}

function heardNow(before: Heard, event: PreviewEvent, key: string): Heard {
  const prepared = before.key === key ? before.prepared : undefined;
  if (event.kind === 'prepared') return { key, prepared: event };
  if (event.kind === 'args' && event.storyId === prepared?.storyId) {
    return { key, prepared: { ...prepared, args: event.args } };
  }
  return prepared ? { key, prepared } : { key };
}

/** Whether the preview has been silent for too long since it was loaded. */
function useSilence(key: string, running: boolean): boolean {
  const [silentKey, setSilentKey] = useState<string | null>(null);
  useEffect(() => {
    if (running) return undefined;
    const timer = setTimeout(() => {
      setSilentKey(key);
    }, answerWithinMs);
    return () => {
      clearTimeout(timer);
    };
  }, [key, running]);
  return !running && silentKey === key;
}

/** Asks something of the preview in `frame`. */
function ask<Type extends keyof PreviewRequests>(
  frame: RefObject<HTMLIFrameElement | null>,
  type: Type,
  payload: PreviewRequests[Type],
): void {
  // An opaque origin cannot be named as the target. The window is ours, and nothing sent is secret.
  frame.current?.contentWindow?.postMessage(previewRequest(type, payload), '*');
}

/**
 * Asks a preview that is in doubt for the story it already shows, which Storybook answers without
 * drawing it again, and settles that it has gone when no answer comes. One that never spoke is not
 * asked: it may still be loading, and `useSilence` waits for it.
 */
function useDoubt(
  frame: RefObject<HTMLIFrameElement | null>,
  { standing, loads, settle }: PreviewFrame,
  running: boolean,
  { storyId, viewMode }: PreviewRequests['setCurrentStory'],
): void {
  const asks = running && standing === 'doubted';
  useEffect(() => {
    if (!asks) return undefined;
    ask(frame, 'setCurrentStory', { storyId, viewMode });
    const timer = setTimeout(() => {
      settle('gone');
    }, confirmWithinMs);
    return () => {
      clearTimeout(timer);
    };
  }, [frame, asks, loads, storyId, viewMode, settle]);
}

/** Hears the preview out: what it has told, for as long as it is the one in the iframe. */
function useHeard(
  frame: RefObject<HTMLIFrameElement | null>,
  { preview, settle }: PreviewFrame,
  { storyId, viewMode }: PreviewRequests['setCurrentStory'],
): Heard {
  const [heard, setHeard] = useState<Heard>({ key: '' });
  const { key, startId } = preview;
  const onEvent = useMemo(
    () => (event: PreviewEvent) => {
      settle('sure');
      if (event.kind === 'selected' && event.storyId === startId && storyId !== startId) {
        // It has only now opened the story in its address, and the reader has moved on since.
        ask(frame, 'setCurrentStory', { storyId, viewMode });
      }
      setHeard((before) => heardNow(before, event, key));
    },
    [frame, key, settle, startId, storyId, viewMode],
  );
  usePreviewEvents(frame, onEvent);
  return heard;
}

function useArgRows(prepared: Prepared | undefined): readonly ArgRow[] | undefined {
  return useMemo(() => prepared && argRows(prepared.argTypes, prepared.args), [prepared]);
}

function phaseOf(gone: boolean, running: boolean, silent: boolean): LiveStory['phase'] {
  if (gone) return 'gone';
  if (running) return 'running';
  return silent ? 'silent' : 'starting';
}

/**
 * A story of a published Storybook, live: the page for the iframe, the args it reports and a way
 * to change them. The preview is the one that knows the args; a change shows once it has said so.
 * One more of `reloads` loads it again.
 */
export function useLiveStory(
  published: PublishedStorybook,
  entry: StorybookEntry,
  reloads: number,
): LiveStory {
  const frame = useRef<HTMLIFrameElement>(null);
  const inFrame = usePreview(published, entry, reloads);
  const { preview, storybook, onLoad } = inFrame;
  const { key } = preview;
  const gone = inFrame.standing === 'gone';
  const { id: storyId } = entry;
  const viewMode = viewModeOf(entry);

  useEffect(() => {
    // Lost while the preview is still loading: see `selected` in `useHeard`.
    ask(frame, 'setCurrentStory', { storyId, viewMode });
  }, [key, storyId, viewMode]);

  const heard = useHeard(frame, inFrame, { storyId, viewMode });
  const running = heard.key === key && !gone;
  const silent = useSilence(key, running);
  useDoubt(frame, inFrame, running, { storyId, viewMode });
  const prepared = running && heard.prepared?.storyId === storyId ? heard.prepared : undefined;
  return {
    frame,
    preview,
    storybook,
    phase: phaseOf(gone, running, silent),
    args: useArgRows(prepared),
    setArg: (name, value) => {
      ask(frame, 'updateStoryArgs', { storyId, updatedArgs: { [name]: value } });
    },
    resetArgs: () => {
      ask(frame, 'resetStoryArgs', { storyId });
    },
    onLoad,
  };
}
