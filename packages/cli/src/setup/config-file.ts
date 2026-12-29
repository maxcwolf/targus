import type { TargusConfig } from '../project-config.ts';
import type { DetectedApp } from './detect-app.ts';

/** A type every Xcode of the last years can create, and the one the guides use. */
const defaultDevice = 'iPhone 16';

/** The targus config of an app: what it captures, and where the two builds are. */
export function configOf({ onDevice, web }: DetectedApp, appPath: string): TargusConfig {
  return {
    platforms: {
      ...(onDevice === null ? {} : { ios: { app: appPath, devices: [defaultDevice] } }),
      ...(web === null ? {} : { web: { storybook: web.outputDir } }),
    },
  };
}

/** JavaScript source of a config value, as a person would write it. */
function source(value: unknown, indent = ''): string {
  if (Array.isArray(value)) return `[${value.map((item) => source(item)).join(', ')}]`;
  if (typeof value !== 'object' || value === null) return `'${String(value)}'`;
  const inner = `${indent}  `;
  const lines = Object.entries(value).map(
    ([key, item]) => `${inner}${key}: ${source(item, inner)},`,
  );
  return `{\n${lines.join('\n')}\n${indent}}`;
}

export function configModule(config: TargusConfig): string {
  return `import { defineConfig } from '@targus/cli';\n\nexport default defineConfig(${source(config)});\n`;
}

export function configJson(config: TargusConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}
