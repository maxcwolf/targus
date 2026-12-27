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
