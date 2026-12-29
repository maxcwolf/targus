import { pathToFileURL } from 'node:url';

const hasCode = (value: unknown, code: string): boolean =>
  typeof value === 'object' && value !== null && 'code' in value && value.code === code;

/**
 * Import a config file with Node, without the advice Node gives when package.json has no `type`: to
 * add `"type": "module"`. In a React Native app that stops metro.config.js and babel.config.js.
 */
export async function importModule(file: string): Promise<unknown> {
  const emitWarning = process.emitWarning.bind(process);
  process.emitWarning = (warning: string | Error, ...rest: unknown[]) => {
    if (rest.some((option) => hasCode(option, 'MODULE_TYPELESS_PACKAGE_JSON'))) return;
    Reflect.apply(emitWarning, undefined, [warning, ...rest]);
  };
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    process.emitWarning = emitWarning;
  }
}
