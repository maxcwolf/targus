import type { Platform } from '@targus/core/browser';
import type { ReactElement } from 'react';

const drawings: Record<Platform, ReactElement> = {
  ios: (
    <>
      <rect x="4.25" y="1.25" width="7.5" height="13.5" rx="1.8" />
      <path d="M7 3.4h2" />
    </>
  ),
  android: (
    <>
      <path d="M2.5 11.5a5.5 5.5 0 0 1 11 0z" />
      <path d="M4.6 6.6 3.4 4.4M11.4 6.6l1.2-2.2M6 9.2h.01M10 9.2h.01" />
    </>
  ),
  web: (
    <>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M1.8 8h12.4M8 1.8c3.4 3.6 3.4 8.8 0 12.4M8 1.8c-3.4 3.6-3.4 8.8 0 12.4" />
    </>
  ),
};

/** A drawing of what a build was captured on, beside the word for it. */
export function PlatformIcon({ platform }: { readonly platform: Platform }): ReactElement {
  return (
    <svg
      className="platform-icon"
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {drawings[platform]}
    </svg>
  );
}
