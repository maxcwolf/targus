/**
 * `parameters.targus` on a story or in preview.tsx. Every field is optional. The `withTargus`
 * decorator reports it to the CLI, which validates it with `@targus/core`'s `StoryParameters`
 * schema and applies it (ADR 0022); an invalid value makes the story an `error`, never a silent
 * default. This type is that schema's shape, kept here so the app needs no dependency on core
 * (a test checks the two stay equal).
 */
export interface TargusParameters {
  /**
   * Milliseconds to wait after the story renders before the first screenshot, in place of the
   * CLI's `--settle`. From 0 to 10000; a stability retry doubles it.
   */
  readonly delay?: number | undefined;
  /** Leave this story out of capture entirely: no screenshot, not an error. Default false. */
  readonly skip?: boolean | undefined;
  /**
   * Capture the whole story when it is taller than the screen. Default true; false captures the
   * screen. A web capture has the whole story anyway.
   */
  readonly fullHeight?: boolean | undefined;
  /**
   * How far apart two colours may be and still count as the same, from 0 (any difference counts)
   * to 1, as Chromatic's `diffThreshold`. Default 0.063. Lower it for a story whose colours change
   * subtly.
   */
  readonly diffThreshold?: number | undefined;
  /** Count pixels that differ only by anti-aliasing, as Chromatic's does. Default false. */
  readonly diffIncludeAntiAliasing?: boolean | undefined;
  /**
   * Named modes, each captured as its own variant, as Chromatic writes them: globals to set,
   * an optional `viewport`, and `disable`. A device has no viewport to set: it captures the modes
   * that set a global.
   */
  readonly modes?: Record<string, TargusMode> | undefined;
  /**
   * Light and dark mode, to capture the story in on a device beside the run's own appearance:
   * each is its own snapshot, named after it (`<story id>@dark`). A web capture ignores it.
   */
  readonly appearances?: TargusAppearance[] | undefined;
  /**
   * System text sizes to capture the story at on a device, beside its default capture: each is
   * its own snapshot, named after the size (`<story id>@ax5`). A web capture ignores it.
   */
  readonly contentSizes?: TargusContentSize[] | undefined;
}

/**
 * A mode viewport: a width in CSS pixels (`390` or `'390px'`), an object with a width, a height
 * or both, or the name of one of Storybook's `parameters.viewport.options`.
 */
export type TargusModeViewport =
  string | number | { width?: string | number | undefined; height?: string | number | undefined };

/** The value of a Storybook global: any JSON value. */
export type TargusGlobalValue =
  | string
  | number
  | boolean
  | null
  | readonly TargusGlobalValue[]
  | { readonly [key: string]: TargusGlobalValue };

/** One mode: the globals it sets (`theme: 'dark'`), plus `viewport` and `disable`. */
export type TargusMode = Flatten<
  Record<string, TargusGlobalValue> & {
    disable?: boolean | undefined;
    viewport?: TargusModeViewport | undefined;
  }
>;

/** A device's light or dark mode. */
export type TargusAppearance = 'light' | 'dark';

/**
 * A device's system text size, as Settings > Accessibility > Larger Text sets it: the seven
 * standard sizes, then the five accessibility sizes. `l` is the default.
 */
export type TargusContentSize =
  'xs' | 's' | 'm' | 'l' | 'xl' | 'xxl' | 'xxxl' | 'ax1' | 'ax2' | 'ax3' | 'ax4' | 'ax5';

/** One object type from an intersection, as zod infers a schema with a catchall. */
type Flatten<T> = { [K in keyof T]: T[K] } & {};
