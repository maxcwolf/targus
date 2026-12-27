import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import { writeAppDir } from './setup/app-dir.fake.ts';

const source = fileURLToPath(new URL('import-module.ts', import.meta.url));

/** What Node prints when it loads `config` in an app without a `type`, as the bin does. */
async function stderrOf(config: string): Promise<string> {
  const root = await writeAppDir({ 'package.json': '{}', 'targus.config.ts': config });
  const script = `import { importModule } from ${JSON.stringify(source)};
const { default: loaded } = await importModule(${JSON.stringify(`${root}/targus.config.ts`)});
console.log(loaded.ok);`;
  const { stdout, stderr } = await promisify(execFile)(process.execPath, [
    '--input-type=module',
    '--eval',
    script,
  ]);
  expect(stdout).toBe('true\n');
  return stderr;
}

describe('importModule', () => {
  it('does not pass on the advice to add "type": "module"', async () => {
    expect(await stderrOf('export default { ok: true };\n')).toBe('');
  });

  it('passes on every other warning', async () => {
    const config =
      "process.emitWarning('mind the gap', { code: 'X1' });\nexport default { ok: true };\n";

    expect(await stderrOf(config)).toContain('[X1] Warning: mind the gap');
  });
});
