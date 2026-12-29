import type { ComponentDoc, Prop, StoryDetails } from '@targus/core/browser';

/** A prop of the story's component, an arg the story sets, or, mostly, both. */
export interface PropRow {
  readonly name: string;
  readonly required: boolean;
  /** What the story sets it to; undefined when it leaves it alone. */
  readonly value: string | undefined;
  readonly type: string | null;
  readonly description: string | null;
  readonly defaultValue: string | null;
}

/** Types that say less than the list of values the prop takes. */
const vagueTypes = new Set(['string', 'number', 'enum', 'union']);
/** What docs generators write for a type they could not read. */
const unknownTypes = new Set(['unknown', 'any', 'other']);

function typeOf({ type, options = [] }: Prop): string | null {
  const known = type === null || unknownTypes.has(type) ? null : type;
  const isVague = known === null || vagueTypes.has(known);
  return isVague && options.length > 0 ? options.join(' | ') : known;
}

/** The args the story sets, as it orders them, then the other props of its component. */
export function propRows(component: ComponentDoc | undefined, story: StoryDetails): PropRow[] {
  const props = new Map(component?.props.map((prop) => [prop.name, prop]));
  const row = (name: string, value?: string): PropRow => {
    const prop = props.get(name);
    return {
      name,
      value,
      required: prop?.required ?? false,
      type: prop ? typeOf(prop) : null,
      description: prop?.description ?? null,
      defaultValue: prop?.defaultValue ?? null,
    };
  };
  const set = new Set(story.args.map(({ name }) => name));
  const others = [...props.keys()].filter((name) => !set.has(name));
  return [
    ...story.args.map(({ name, value }) => row(name, value)),
    ...others.map((name) => row(name)),
  ];
}
