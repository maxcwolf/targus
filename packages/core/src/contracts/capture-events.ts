import { z } from 'zod';

/**
 * What the CLI and an app that runs `withTargus` say to each other beside a story's parameters, on
 * Storybook's channel (ADR 0062). The app sends the first when it renders its first story, before it
 * can report one, and the second when it opens an alert, an action sheet or a share sheet. The CLI
 * asks with the third whether the story on screen never holds still, and the app answers with the
 * fourth. The app sends the last each time it has drawn the story in the device's settings, first
 * when a story mounts (ADR 0065).
 */
export const captureReadyEvent = 'targus/ready';
/**
 * The CLI tells an app that did not say it is ready with its first story that this is a capture. On
 * Android no app knows that by itself (ADR 0072). It then says that it is ready.
 */
export const captureStartEvent = 'targus/capture';
export const nativeDialogEvent = 'targus/nativeDialog';
export const animatingQueryEvent = 'targus/isAnimating';
export const animatingEvent = 'targus/animating';
export const settingsEvent = 'targus/settings';

/** The payload of `animatingEvent`. */
export const AnimatingPayload = z.object({ animating: z.boolean() });
export type AnimatingPayload = z.infer<typeof AnimatingPayload>;

/** The payload of `settingsEvent`; null for what the app cannot tell. */
export const DrawnSettingsPayload = z.object({
  appearance: z.string().nullable(),
  fontScale: z.number().nullable(),
});
export type DrawnSettingsPayload = z.infer<typeof DrawnSettingsPayload>;

/**
 * The CLI asks the app to give the story on screen another height, to move it up, and to say how
 * much of it is hidden; the app answers once it has drawn it so (ADR 0071).
 */
export const surfaceQueryEvent = 'targus/surface';
export const surfaceEvent = 'targus/surfaceMeasured';

const points = z.number();
const size = points.nonnegative();

/** The payload of `surfaceEvent`: what the app measured (see `Surface`), or why it could not. */
export const SurfacePayload = z.object({
  requestId: z.number(),
  answer: z.union([
    /** `ofStory`: it says something about this story, and not about the app. */
    z.object({ error: z.string(), ofStory: z.boolean().default(false) }),
    z.object({
      window: z.object({ width: points.positive(), height: points.positive() }),
      container: z.object({ y: points, width: points, height: points }),
      lists: z.array(z.object({ content: size, shown: size, modal: z.boolean() })),
      below: size,
      above: size,
      modal: size.nullable(),
    }),
  ]),
});
export type SurfacePayload = z.infer<typeof SurfacePayload>;
