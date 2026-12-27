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
 * The app is in front of everything else on the screen, which it may not be yet when it has drawn its
 * first story (ADR 0065). It is sent once, by an app whose `captureReadyEvent` says so.
 */
export const inFrontEvent = 'targus/inFront';
/**
 * The CLI tells an app that did not say it is ready with its first story that this is a capture. On
 * Android no app knows that by itself (ADR 0072). It then says that it is ready.
 */
export const captureStartEvent = 'targus/capture';
export const nativeDialogEvent = 'targus/nativeDialog';
export const animatingQueryEvent = 'targus/isAnimating';
export const animatingEvent = 'targus/animating';
export const settingsEvent = 'targus/settings';
/**
 * The app is about to mount the story on screen anew, for another text size or because Storybook was
 * told to, and will report it again. What it said of the story before no longer holds.
 */
export const remountingEvent = 'targus/remounting';
/**
 * The CLI is done with the story on screen. The app takes it down before the device is put back, and
 * shows it again when it is remounted, or drawn in other globals.
 */
export const takeDownEvent = 'targus/takeDown';

/** The payload of `captureReadyEvent`; an older app does not say when it is in front. */
export const CaptureReadyPayload = z.object({ tellsFront: z.boolean().default(false) });
export type CaptureReadyPayload = z.infer<typeof CaptureReadyPayload>;

/** The payload of `animatingEvent`. */
export const AnimatingPayload = z.object({ animating: z.boolean() });
export type AnimatingPayload = z.infer<typeof AnimatingPayload>;

/** The payload of `settingsEvent`; null for what the app cannot tell. */
export const DrawnSettingsPayload = z.object({
  appearance: z.string().nullable(),
  fontScale: z.number().nullable(),
  /** The story has set the appearance itself, and keeps it whatever the device is set to. */
  ownAppearance: z.boolean().optional(),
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
      /** When the images were waited for: how many of them failed, or took too long. */
      missingImages: z.number().optional(),
    }),
  ]),
});
export type SurfacePayload = z.infer<typeof SurfacePayload>;
