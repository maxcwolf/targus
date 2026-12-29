import { TargusError } from '@targus/core';

import type { ExecError } from './exec.adapter.ts';

/** `INSTALL_FAILED_…`, the reason `adb install` gives, and what may follow it. */
const failure = /(INSTALL_[A-Z_]+)(?::\s*([^\]\n]*))?/;

/** Another build of the same app is there, with another signature or a later version. */
const otherBuild = new Set([
  'INSTALL_FAILED_UPDATE_INCOMPATIBLE',
  'INSTALL_FAILED_VERSION_DOWNGRADE',
]);

interface RefusingDevice {
  readonly serial: string;
  /** The kind of processor, such as `x86_64`; empty when it did not say. */
  readonly abi: string;
}

function parseFailure(said: string): { readonly code: string; readonly detail: string } {
  const [, code = '', detail = ''] = failure.exec(said) ?? [];
  return { code, detail };
}

/** What to do about an install that Android refused. */
export function installFailure(error: ExecError, { serial, abi }: RefusingDevice): TargusError {
  const said = error.stderr.trim() || error.message;
  const { code, detail } = parseFailure(said);
  const refused = (message: string) => new TargusError('bad_request', message, { cause: error });
  if (code === 'INSTALL_FAILED_NO_MATCHING_ABIS') {
    const kind = abi || 'x86_64';
    return refused(
      `the APK has no code for this emulator (${kind}): build it with ` +
        `-PreactNativeArchitectures=${kind}`,
    );
  }
  if (otherBuild.has(code)) {
    const [, id = '<application id>'] = /[Pp]ackage (\w+(?:\.\w+)+)/.exec(detail) ?? [];
    return refused(
      `another build of the app is installed, which this one cannot replace (${code}): remove it ` +
        `with \`adb -s ${serial} uninstall ${id}\`, which deletes its data`,
    );
  }
  return refused(`Android did not install the app: ${said}`);
}
