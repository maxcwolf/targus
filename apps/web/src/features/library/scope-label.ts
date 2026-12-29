import type { Platform } from '@targus/core/browser';

import { platformLabel } from '../../components/format.ts';

/** "iOS", or "iOS (ipad)". */
export const scopeLabel = (platform: Platform, target: string): string =>
  `${platformLabel(platform)}${target === '' ? '' : ` (${target})`}`;
