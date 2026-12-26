import { z } from 'zod';

/**
 * What the CLI and an app that runs `withTargus` say to each other beside a story's parameters, on
 * Storybook's channel (ADR 0062). The app sends the first when it renders its first story, before it
 * can report one, and the second when it opens an alert, an action sheet or a share sheet. The CLI
 * asks with the third whether the story on screen never holds still, and the app answers with the
 * last.
 */
export const captureReadyEvent = 'targus/ready';
export const nativeDialogEvent = 'targus/nativeDialog';
export const animatingQueryEvent = 'targus/isAnimating';
export const animatingEvent = 'targus/animating';

/** The payload of `animatingEvent`. */
export const AnimatingPayload = z.object({ animating: z.boolean() });
export type AnimatingPayload = z.infer<typeof AnimatingPayload>;
