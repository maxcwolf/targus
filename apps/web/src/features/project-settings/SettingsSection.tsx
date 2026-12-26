import { type ReactElement, type ReactNode, type Ref, useId } from 'react';

export interface SettingsSectionProps {
  readonly title: string;
  /** To give the heading focus, when what had it is gone from the section. */
  readonly headingRef?: Ref<HTMLHeadingElement>;
  readonly children: ReactNode;
}

/** One part of the settings page: a card with a heading. */
export function SettingsSection({
  title,
  headingRef,
  children,
}: SettingsSectionProps): ReactElement {
  const id = useId();
  return (
    <section className="card settings-section" aria-labelledby={id}>
      <h2 id={id} ref={headingRef} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </section>
  );
}
