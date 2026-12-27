import { displayValue, isTelejsonMark, resolveTelejson } from '@targus/core/browser';
import { z } from 'zod';

import type { Told } from './channel.ts';

/** A value that arrives whole through the channel, so it can be sent back as it was. */
export type PlainValue = string | number | boolean | null | undefined;

export interface ArgOption {
  readonly label: string;
  readonly value: PlainValue;
}

/** How an arg is changed. One that is not listed here can only be looked at. */
export type ArgControl =
  | { readonly kind: 'none' }
  | { readonly kind: 'text' | 'boolean' }
  | {
      readonly kind: 'number';
      readonly min?: number | undefined;
      readonly max?: number | undefined;
      readonly step?: number | undefined;
    }
  | { readonly kind: 'select' | 'radio'; readonly options: readonly ArgOption[] };

/** One arg of the story on screen: a row of the controls. */
export interface ArgRow {
  readonly name: string;
  readonly control: ArgControl;
  readonly value: unknown;
  /** The value in words, for an arg that can only be looked at. */
  readonly text: string;
}

/** More than any component has; a message of many thousands must not freeze the page. */
const maxRows = 200;

const bound = z.number().optional().catch(undefined);
const flag = z.boolean().optional().catch(undefined);
const Control = z.object({
  type: z.string(),
  disable: flag,
  min: bound,
  max: bound,
  step: bound,
  labels: z.record(z.string(), z.string()).optional().catch(undefined),
});
type Labels = z.infer<typeof Control>['labels'];

/** Storybook names a control on its own or in an object, and an arg without one has `false`. */
const ArgType = z.object({
  control: z.unknown().optional(),
  options: z.unknown().optional(),
  table: z.object({ disable: flag, readonly: flag }).optional().catch(undefined),
});

const none: ArgControl = { kind: 'none' };

/** Not so for a date or a function, which arrive as text that stands for them. */
function isPlain(value: unknown): value is PlainValue {
  if (isTelejsonMark(value)) return false;
  return value === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof value);
}

/** Reads a value nested in what is known of the args. */
type ReadValue = (value: unknown) => unknown;

/** The control for a list of options, if each of them can be sent back as it came. */
function choice(kind: 'select' | 'radio', labels: Labels, options: unknown, read: ReadValue) {
  const values = Array.isArray(options) ? options.map(read) : [];
  if (values.length === 0 || !values.every(isPlain)) return none;
  const label = (value: PlainValue): string => labels?.[String(value)] ?? String(value);
  return { kind, options: values.map((value) => ({ value, label: label(value) })) };
}

/** Which of ours stands in for each of Storybook's controls. */
const kinds = new Map<string, Exclude<ArgControl['kind'], 'none'>>([
  ['text', 'text'],
  ['boolean', 'boolean'],
  ['number', 'number'],
  ['range', 'number'],
  ['select', 'select'],
  ['radio', 'radio'],
  ['inline-radio', 'radio'],
]);

/** Storybook gives a `ReactNode` an editor for objects; the text of a button is one, and is text. */
function kindOf(type: string, value: unknown) {
  return type === 'object' && typeof value === 'string' ? 'text' : kinds.get(type);
}

/** What the story says of the arg's control; undefined when it gives it none that may be used. */
function givenControl({ control, table }: z.infer<typeof ArgType>, read: ReadValue) {
  const named = read(control);
  const { data } = Control.safeParse(typeof named === 'string' ? { type: named } : named);
  return data?.disable === true || table?.readonly === true ? undefined : data;
}

function controlOf(argType: z.infer<typeof ArgType>, value: unknown, read: ReadValue): ArgControl {
  const data = givenControl(argType, read);
  const kind = data && kindOf(data.type, value);
  // An element or a list in an arg that takes text too: editing it as text would lose it.
  if (data === undefined || kind === undefined || !isPlain(value)) return none;
  if (kind === 'select' || kind === 'radio') {
    return choice(kind, data.labels, read(argType.options), read);
  }
  return kind === 'number' ? { kind, min: data.min, max: data.max, step: data.step } : { kind };
}

/**
 * A row for each arg the story documents, in the order Storybook lists them. One that has no value
 * and cannot be given one says nothing about the story, so it is left out.
 */
export function argRows(argTypes: Told, { values, payload }: Told): ArgRow[] {
  const read: ReadValue = (value) => resolveTelejson(value, argTypes.payload);
  return Object.entries(argTypes.values)
    .slice(0, maxRows)
    .flatMap(([name, raw]) => {
      const { data } = ArgType.safeParse(raw);
      if (data === undefined || data.table?.disable === true) return [];
      const value = Object.hasOwn(values, name) ? values[name] : undefined;
      const control = controlOf(data, value, read);
      if (control === none && value === undefined) return [];
      return [{ name, control, value, text: displayValue(value, payload) }];
    });
}
