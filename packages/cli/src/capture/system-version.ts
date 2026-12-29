import { readFile } from 'node:fs/promises';
import { release, type } from 'node:os';

/**
 * The version of the operating system, whose fonts a browser draws with. On Linux it is that of the
 * distribution, such as `ubuntu 24.04`: in a container the kernel is the host's.
 */
export async function systemVersion(system = type(), file = '/etc/os-release'): Promise<string> {
  if (system !== 'Linux') return release();
  const text = await readFile(file, 'utf8').catch(() => '');
  const fields = ['ID', 'VERSION_ID'].map(
    (name) => new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm').exec(text)?.[1] ?? '',
  );
  return fields.join(' ').trim() || release();
}
