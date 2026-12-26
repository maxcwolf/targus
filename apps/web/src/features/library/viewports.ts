import type { Build } from '@targus/core/browser';

import type { ScreenSize } from '../storybook/index.ts';
import { isDevice } from './capture-sizes.ts';

/** What the live story can be looked at in. */
export type ViewportId = 'device' | 'phone' | 'tablet' | 'fill';

export interface Viewport {
  readonly id: ViewportId;
  readonly label: string;
  /** Null takes all the room there is. */
  readonly size: ScreenSize | null;
}

const [phone, tablet] = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
];

const sized = (name: string, { width, height }: ScreenSize): string =>
  `${name} (${String(Math.round(width))} × ${String(Math.round(height))})`;

/** The viewports to choose from. `device` is the screen the captures are of, when they are. */
export function viewportsFor(device: ScreenSize | null): Viewport[] {
  return [
    ...(device
      ? [{ id: 'device', label: sized('Device', device), size: device } satisfies Viewport]
      : []),
    { id: 'phone', label: sized('Phone', phone), size: phone },
    { id: 'tablet', label: sized('Tablet', tablet), size: tablet },
    { id: 'fill', label: 'Fill', size: null },
  ];
}

/** Whether the browser is a phone's, either way up. */
const onPhone = (): boolean => globalThis.matchMedia('(width < 640px), (height < 480px)').matches;

/**
 * The viewport to start in: the device of the captures. A browser that is itself a phone is the
 * device, so there the story fills it, and so does the story of a web app.
 */
function defaultViewport(build: Build | null): ViewportId {
  if (onPhone()) return 'fill';
  if (build === null) return 'phone';
  return isDevice(build) ? 'device' : 'fill';
}

/** The viewport picked, else the default one. */
export function currentViewport(
  viewports: readonly Viewport[],
  picked: ViewportId | undefined,
  build: Build | null,
): Viewport {
  const find = (id: ViewportId | undefined) => viewports.find((viewport) => viewport.id === id);
  return find(picked) ?? find(defaultViewport(build)) ?? { id: 'fill', label: 'Fill', size: null };
}
