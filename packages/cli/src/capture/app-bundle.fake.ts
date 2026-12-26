import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Test-only: write the smallest directory `checkAppBundle` accepts as an app, and return it. */
export async function writeFakeApp(appPath: string): Promise<string> {
  await mkdir(appPath, { recursive: true });
  await writeFile(path.join(appPath, 'Info.plist'), '<plist/>');
  return appPath;
}
