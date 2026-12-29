import { findAdb } from './android-sdk.adapter.ts';
import { ExecError, type Exec } from './exec.adapter.ts';

const seconds = 1000;

/** How long an `adb` call may take when it is not told: anything but an install answers at once. */
const defaultTimeoutMs = 30 * seconds;

/** What a shell takes as it is. */
const plainWord = /^[\w@%+=:,./-]+$/;

/** One word of a command for the device's shell, whatever is in it. */
export function shellWord(word: string): string {
  return plainWord.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

/** Words as a command for the device's shell. `adb shell` joins its arguments without quoting. */
export const shellCommand = (...words: readonly string[]): string => words.map(shellWord).join(' ');

/** Whether a program ended by itself with exit code `code`, and complained of nothing. */
export function endedWith(error: unknown, code: number): boolean {
  if (!(error instanceof ExecError) || error.stderr.trim() !== '') return false;
  const { cause } = error;
  return cause instanceof Error && 'code' in cause && cause.code === code;
}

/** One Android device, as `adb -s <serial>` reaches it. */
export class Adb {
  private program: Promise<string> | undefined;

  constructor(
    readonly serial: string,
    private readonly exec: Exec,
    /** Finds `adb` itself, with the first call. */
    private readonly find: (exec: Exec) => Promise<string> = findAdb,
  ) {}

  /** Run `adb -s <serial> <args>` and answer what it printed. */
  async bytes(args: readonly string[], timeoutMs = defaultTimeoutMs): Promise<Buffer> {
    this.program ??= this.find(this.exec);
    const { stdout } = await this.exec(await this.program, ['-s', this.serial, ...args], {
      timeoutMs,
    });
    return stdout;
  }

  async text(args: readonly string[], timeoutMs?: number): Promise<string> {
    return (await this.bytes(args, timeoutMs)).toString('utf8').trim();
  }

  /** Run `command` in the device's shell. It fails with the exit code of the last part of it. */
  shell(command: string, timeoutMs?: number): Promise<string> {
    return this.text(['shell', command], timeoutMs);
  }
}
