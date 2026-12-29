import type { ReactElement, ReactNode } from 'react';

function Icon({ children, size = 16 }: { readonly children: ReactNode; readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function GridIcon(): ReactElement {
  return (
    <Icon size={18}>
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="5" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
      <rect x="9" y="9" width="5" height="5" rx="1" />
    </Icon>
  );
}

/** Three dots: what else can be done with it. */
export function MoreIcon(): ReactElement {
  return (
    <Icon>
      <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth={2.4} />
    </Icon>
  );
}

export function LinkIcon(): ReactElement {
  return (
    <Icon>
      <path d="M6.5 9.5a2.8 2.8 0 0 0 4 0l2.3-2.3a2.8 2.8 0 0 0-4-4L8 4" />
      <path d="M9.5 6.5a2.8 2.8 0 0 0-4 0L3.2 8.8a2.8 2.8 0 0 0 4 4L8 12" />
    </Icon>
  );
}

export function ListIcon(): ReactElement {
  return (
    <Icon size={18}>
      <path d="M5.5 4h8.5M5.5 8h8.5M5.5 12h8.5" />
      <circle cx="2.5" cy="4" r="0.6" fill="currentColor" />
      <circle cx="2.5" cy="8" r="0.6" fill="currentColor" />
      <circle cx="2.5" cy="12" r="0.6" fill="currentColor" />
    </Icon>
  );
}

/** A speech bubble. */
export function CommentIcon(): ReactElement {
  return (
    <Icon>
      <path d="M3.5 3h9A1.5 1.5 0 0 1 14 4.5v5a1.5 1.5 0 0 1-1.5 1.5H8l-3.5 2.8V11h-1A1.5 1.5 0 0 1 2 9.5v-5A1.5 1.5 0 0 1 3.5 3Z" />
    </Icon>
  );
}

/** Three book spines: the project's library of stories. */
export function LibraryIcon(): ReactElement {
  return (
    <Icon size={18}>
      <path d="M3 2.5v11M6.5 2.5v11" />
      <path d="M9.6 3.4l3.4 9.9" />
      <path d="M2 13.5h12" />
    </Icon>
  );
}

/** Two sliders: the project's settings. */
export function SettingsIcon(): ReactElement {
  return (
    <Icon size={18}>
      <path d="M2 5h6.5M12.5 5H14M2 11h1.5M7.5 11H14" />
      <circle cx="10.5" cy="5" r="2" />
      <circle cx="5.5" cy="11" r="2" />
    </Icon>
  );
}

export function ChevronLeftIcon(): ReactElement {
  return (
    <Icon>
      <path d="M10 3.5 5.5 8l4.5 4.5" />
    </Icon>
  );
}

export function ChevronRightIcon(): ReactElement {
  return (
    <Icon>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </Icon>
  );
}

export function CaretIcon(): ReactElement {
  return (
    <Icon size={12}>
      <path d="M4 6l4 4 4-4" />
    </Icon>
  );
}

export function CheckIcon(): ReactElement {
  return (
    <Icon size={14}>
      <path d="M3 8.5 6.5 12 13 4.5" />
    </Icon>
  );
}

export function CloseIcon(): ReactElement {
  return (
    <Icon size={14}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </Icon>
  );
}

export function OpenIcon(): ReactElement {
  return (
    <Icon size={14}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </Icon>
  );
}

export function DiffIcon(): ReactElement {
  return (
    <Icon>
      <rect x="2" y="2" width="8" height="8" rx="1" />
      <rect x="6" y="6" width="8" height="8" rx="1" fill="currentColor" fillOpacity="0.25" />
    </Icon>
  );
}

export function FitIcon(): ReactElement {
  return (
    <Icon>
      <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
    </Icon>
  );
}

export function ReloadIcon(): ReactElement {
  return (
    <Icon>
      <path d="M13 8a5 5 0 1 1-1.5-3.6L13 6M13 2.5V6H9.5" />
    </Icon>
  );
}

export function ZoomInIcon(): ReactElement {
  return (
    <Icon>
      <path d="M8 3.5v9M3.5 8h9" />
    </Icon>
  );
}

export function ZoomOutIcon(): ReactElement {
  return (
    <Icon>
      <path d="M3.5 8h9" />
    </Icon>
  );
}

/** A frame closing in on a spot: go to the change. */
export function TargetIcon(): ReactElement {
  return (
    <Icon>
      <circle cx="8" cy="8" r="4.5" />
      <path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3" />
    </Icon>
  );
}
