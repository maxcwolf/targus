import { describeError } from '../errors/describe-error.ts';

/** What one check found. A warning does not stop a capture; a problem does. */
export interface Finding {
  readonly level: 'ok' | 'warning' | 'problem';
  readonly what: string;
  /** The one thing to do about it. */
  readonly fix?: string;
}

export const ok = (what: string): Finding => ({ level: 'ok', what });
export const warning = (what: string, fix: string): Finding => ({ level: 'warning', what, fix });
export const problem = (what: string, fix: string): Finding => ({ level: 'problem', what, fix });

/** One thing a capture needs. It answers in a few seconds, and null when it does not apply. */
export type Check = () => Promise<Finding | null>;

/** The text of an error a check did not expect, without the prefix a failed command has. */
export function reasonOf(error: unknown): string {
  return describeError(error, { debug: false }).message.replace(/^error: /, '');
}

/** The finding of a check; one that fails in a way it does not know is a problem of its own. */
export async function runCheck(check: Check): Promise<Finding | null> {
  try {
    return await check();
  } catch (error) {
    const [what = '', ...rest] = reasonOf(error).split('\n');
    return {
      level: 'problem',
      what,
      ...(rest.length === 0 ? {} : { fix: rest.join('\n').trim() }),
    };
  }
}

const labels = { ok: 'ok     ', warning: 'warning', problem: 'PROBLEM' } as const;

/** A finding as lines for the terminal. */
export function formatFinding({ level, what, fix }: Finding): string[] {
  const indent = (text: string): string => text.split('\n').join('\n           ');
  return [
    `  ${labels[level]}  ${indent(what)}`,
    ...(fix === undefined ? [] : [`           ${indent(`fix: ${fix}`)}`]),
  ];
}
