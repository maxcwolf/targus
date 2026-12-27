/** What a command came to. */
export interface ShellResult {
  readonly status: number;
  readonly out: string;
  readonly err: string;
}

export type RunCommand = (words: readonly string[]) => ShellResult;

const token =
  /\s*(?:(&&|\|\||[;()])|(2>&1|2?>\/dev\/null)|((?:'[^']*'|\\.|[^\s'"\\;&|()<>$`])+))\s*/y;

/** The words and operators of a script; anything this shell does not know is a syntax error. */
function tokensOf(script: string): { readonly kind: 'op' | 'redirect' | 'word'; text: string }[] {
  const tokens: ReturnType<typeof tokensOf> = [];
  token.lastIndex = 0;
  while (token.lastIndex < script.length) {
    const at = token.lastIndex;
    const [, op, redirect, word] = token.exec(script) ?? [];
    if (op !== undefined) tokens.push({ kind: 'op', text: op });
    else if (redirect !== undefined) tokens.push({ kind: 'redirect', text: redirect });
    else if (word !== undefined) {
      const text = word.replace(/'([^']*)'|\\(.)/g, (_all, quoted?: string, one?: string) =>
        String(quoted ?? one),
      );
      tokens.push({ kind: 'word', text });
    } else throw new Error(`syntax error in the script at: ${script.slice(at)}`);
  }
  return tokens;
}

/** Whether what follows `op` does not run after a command that ended with `status`. */
const leavesOut = (op: string, status: number): boolean =>
  (op === '&&' && status !== 0) || (op === '||' && status === 0);

/**
 * Test-only: run a script as the shell of an Android device would, as far as targus uses one: words
 * with quotes, `;`, `&&`, `||`, brackets, and output that goes nowhere.
 */
export function runScript(script: string, run: RunCommand): ShellResult {
  const tokens = tokensOf(script);
  const isNext = (text: string): boolean => tokens[0]?.kind === 'op' && tokens[0].text === text;

  const redirected = (result: ShellResult): ShellResult => {
    let { out, err } = result;
    let isSilent = false;
    while (tokens[0]?.kind === 'redirect') {
      const { text = '' } = tokens.shift() ?? {};
      if (text === '>/dev/null') [out, isSilent] = ['', true];
      else if (text === '2>&1') [out, err] = [isSilent ? '' : out + err, ''];
      else err = '';
    }
    return { status: result.status, out, err };
  };

  const term = (isSkipped: boolean): ShellResult => {
    if (isNext('(')) {
      tokens.shift();
      const result = list(isSkipped);
      if (!isNext(')')) throw new Error(`a bracket is not closed in: ${script}`);
      tokens.shift();
      return redirected(result);
    }
    const words: string[] = [];
    while (tokens[0]?.kind === 'word') words.push(tokens.shift()?.text ?? '');
    if (words.length === 0) throw new Error(`a command is missing in: ${script}`);
    return redirected(isSkipped ? { status: 0, out: '', err: '' } : run(words));
  };

  const list = (isSkipped: boolean): ShellResult => {
    let all = term(isSkipped);
    while (tokens.length > 0 && !isNext(')')) {
      const { text: op = '' } = tokens.shift() ?? {};
      const isLeftOut = isSkipped || leavesOut(op, all.status);
      const next = term(isLeftOut);
      if (isLeftOut) continue;
      all = { status: next.status, out: all.out + next.out, err: all.err + next.err };
    }
    return all;
  };

  const result = list(false);
  if (tokens.length > 0) throw new Error(`more than a script: ${script}`);
  return result;
}
