import type { ReactElement, ReactNode } from 'react';

/** Where the guides are; packages/cli/src/setup/guides.ts has the same address. */
const guides = 'https://github.com/maxcwolf/targus/blob/main/docs/guide';

export interface GuideLinkProps {
  /** Its file in docs/guide, such as "quickstart.md", and a heading in it after a "#". */
  readonly page: string;
  readonly children: ReactNode;
}

/** A link to a page of the documentation, in a tab of its own: the reader is in the middle of something. */
export function GuideLink({ page, children }: GuideLinkProps): ReactElement {
  return (
    <a href={`${guides}/${page}`} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}
