import { z } from 'zod';

import { type ReadValue, telejsonReader, toTelejson } from './telejson.ts';

// The messages between this page and the preview in the iframe, in Storybook's own format. The
// preview is a page somebody else wrote (ADR 0052), so what it sends is checked here: only the
// events listed, only of the shape expected, and only up to a size.

/** Which key of the envelope tells Storybook's messages from any other. */
const channelKey = 'storybook-channel';

/** The longest message read. The largest seen, a story's props with their docs, is some 10 KB. */
const maxMessageLength = 1_000_000;

const Envelope = z.object({
  key: z.literal(channelKey),
  event: z.object({ type: z.string(), args: z.array(z.unknown()) }),
});

const StoryId = z.string().min(1).max(1000);
const Values = z.record(z.string(), z.unknown());
const Selected = z.object({ storyId: StoryId });
const Prepared = z.object({
  id: StoryId,
  argTypes: z.unknown().optional(),
  args: z.unknown().optional(),
});
const ArgsUpdated = z.object({ storyId: StoryId, args: z.unknown().optional() });

/** The values of a story's args, or what is known of each arg, by the arg's name. */
export type ArgRecord = Readonly<Record<string, unknown>>;

/** What the preview says that this page acts on. */
export type PreviewEvent =
  | { readonly kind: 'selected'; readonly storyId: string }
  | {
      readonly kind: 'prepared';
      readonly storyId: string;
      readonly argTypes: ArgRecord;
      readonly args: ArgRecord;
      /** Reads a value nested in `argTypes`. */
      readonly read: ReadValue;
    }
  | { readonly kind: 'args'; readonly storyId: string; readonly args: ArgRecord }
  /** The preview shows a message of its own instead of a story. */
  | { readonly kind: 'failed' };

/** An object of the message whose values are read; empty when it is not one. */
function recordOf(value: unknown, read: ReadValue): ArgRecord {
  const record = Values.safeParse(read(value));
  if (!record.success) return {};
  return Object.fromEntries(Object.entries(record.data).map(([name, item]) => [name, read(item)]));
}

type Parse = (payload: unknown, read: ReadValue) => PreviewEvent | undefined;

const failed: Parse = () => ({ kind: 'failed' });

/** Every event that is listened to; any other is dropped. */
const events = new Map<string, Parse>([
  [
    'currentStoryWasSet',
    (payload) => {
      const { data } = Selected.safeParse(payload);
      return data && { kind: 'selected', storyId: data.storyId };
    },
  ],
  [
    'storyPrepared',
    (payload, read) => {
      const { data } = Prepared.safeParse(payload);
      if (data === undefined) return undefined;
      const [argTypes, args] = [recordOf(data.argTypes, read), recordOf(data.args, read)];
      return { kind: 'prepared', storyId: data.id, argTypes, args, read };
    },
  ],
  [
    'storyArgsUpdated',
    (payload, read) => {
      const { data } = ArgsUpdated.safeParse(payload);
      return data && { kind: 'args', storyId: data.storyId, args: recordOf(data.args, read) };
    },
  ],
  ['storyMissing', failed],
  ['configError', failed],
]);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The event in a message's `data`, or undefined for anything that is not one of `events`. */
export function readPreviewEvent(data: unknown): PreviewEvent | undefined {
  if (typeof data !== 'string' || data.length > maxMessageLength) return undefined;
  const message = Envelope.safeParse(parseJson(data));
  if (!message.success) return undefined;
  const { type, args } = message.data.event;
  const read = telejsonReader(message.data);
  return events.get(type)?.(read(args[0]), read);
}

/** What this page asks of the preview, by the name of Storybook's event. */
export interface PreviewRequests {
  setCurrentStory: { readonly storyId: string; readonly viewMode: 'story' | 'docs' };
  updateStoryArgs: { readonly storyId: string; readonly updatedArgs: ArgRecord };
  resetStoryArgs: { readonly storyId: string };
}

/** The message that asks for it. */
export function previewRequest<Type extends keyof PreviewRequests>(
  type: Type,
  payload: PreviewRequests[Type],
): string {
  return toTelejson({ key: channelKey, event: { type, args: [payload], from: 'targus' } });
}
