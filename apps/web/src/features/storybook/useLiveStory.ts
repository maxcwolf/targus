import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';

import { type ArgRow, argRows } from './arg-controls.ts';
import {
  type PreviewEvent,
  previewRequest,
  type PreviewRequests,
  readPreviewEvent,
} from './channel.ts';
import type { PublishedStorybook, StorybookEntry } from './usePublishedStorybook.ts';

/** How long a preview may take to say anything, on a slow connection too. */
const answerWithinMs = 20_000;

/** A page of the Storybook that is loaded in the iframe. */
interface Preview {
  /** Tells one load from another, also of the same address. */
  readonly key: string;
  readonly src: string;
  /** The entry it opens on. The others are switched to by message, which loads far less. */
  readonly startId: string;
}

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

const viewModeOf = (entry: StorybookEntry): 'story' | 'docs' =>
  entry.type === 'docs' ? 'docs' : 'story';

/** What is in the iframe, and what was asked for when it was loaded. */
interface Loaded {
  readonly storybook: PublishedStorybook;
  readonly preview: Preview;
  readonly entryId: string;
  readonly reloads: number;
  /** How many pages the iframe has shown. The first is the preview; any other took its place. */
  readonly pages: number;
}

function load(
  storybook: PublishedStorybook,
  entry: StorybookEntry,
  reloads: number,
  key: string,
): Loaded {
  const search = new URLSearchParams({ id: entry.id, viewMode: viewModeOf(entry) });
  const src = `${storybook.baseUrl}iframe.html?${search.toString()}`;
  const preview = { key, src, startId: entry.id };
  return { storybook, preview, entryId: entry.id, reloads, pages: 0 };
}

/**
 * The page to have in the iframe. It stays while the reader goes from story to story, unless it is
 * asked for again, has gone, or came by a link that has been renewed since (they work for a few
 * hours). In the last case the next story starts on the new link, and never the one on screen,
 * which would lose what was typed into it.
 */
function usePreview(
  storybook: PublishedStorybook,
  entry: StorybookEntry,
  reloads: number,
): Loaded & { readonly gone: boolean; readonly onLoad: () => void } {
  const [loaded, setLoaded] = useState(() => load(storybook, entry, reloads, '0'));
  const gone = loaded.pages > 1;
  const next = loaded.entryId !== entry.id;
  if (
    loaded.reloads !== reloads ||
    (next && (gone || loaded.storybook.baseUrl !== storybook.baseUrl))
  ) {
    setLoaded(load(storybook, entry, reloads, String(Number(loaded.preview.key) + 1)));
  } else if (next) {
    setLoaded({ ...loaded, entryId: entry.id });
  }
  return {
    ...loaded,
    gone,
    onLoad: () => {
      setLoaded((before) => ({ ...before, pages: before.pages + 1 }));
    },
  };
}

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

function useArgRows(prepared: Prepared | undefined): readonly ArgRow[] | undefined {
  return useMemo(
    () => prepared && argRows(prepared.argTypes, prepared.args, prepared.read),
    [prepared],
  );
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
  const { preview, storybook, gone, onLoad } = usePreview(published, entry, reloads);
  const [heard, setHeard] = useState<{ key: string; prepared?: Prepared }>({ key: '' });
  const { id: storyId } = entry;
  const viewMode = viewModeOf(entry);
  const { key, startId } = preview;

  useEffect(() => {
    // Lost while the preview is still loading: see `selected` below.
    ask(frame, 'setCurrentStory', { storyId, viewMode });
  }, [key, storyId, viewMode]);

  const onEvent = useMemo(
    () => (event: PreviewEvent) => {
      if (event.kind === 'selected' && event.storyId === startId && storyId !== startId) {
        // It has only now opened the story in its address, and the reader has moved on since.
        ask(frame, 'setCurrentStory', { storyId, viewMode });
      }
      setHeard((before) => {
        const prepared = before.key === key ? before.prepared : undefined;
        if (event.kind === 'prepared') return { key, prepared: event };
        if (event.kind === 'args' && event.storyId === prepared?.storyId) {
          return { key, prepared: { ...prepared, args: event.args } };
        }
        return prepared ? { key, prepared } : { key };
      });
    },
    [key, startId, storyId, viewMode],
  );
  usePreviewEvents(frame, onEvent);

  const running = heard.key === key && !gone;
  const silent = useSilence(key, running);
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
