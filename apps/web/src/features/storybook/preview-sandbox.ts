/**
 * How every iframe with a published Storybook is confined. It is a page somebody else wrote, on our
 * own host, so it runs without an origin: `allow-same-origin` must never be added (ADR 0052). Nor
 * may it navigate this page or open a window.
 */
export const previewSandbox = {
  sandbox: 'allow-scripts allow-forms allow-modals',
  referrerPolicy: 'no-referrer',
} as const;
