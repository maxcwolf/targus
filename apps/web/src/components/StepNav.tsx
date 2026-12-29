import type { ReactElement } from 'react';

import { ChevronLeftIcon, ChevronRightIcon } from './icons.tsx';
import { Tooltip } from './Tooltip.tsx';
import './StepNav.css';

/** What a step's link has to be given, whatever kind of link it is. */
export interface StepLinkProps {
  readonly className: string;
  readonly 'aria-label': string;
  readonly 'aria-describedby': string | undefined;
  readonly children: ReactElement;
}

const steps = {
  previous: { label: 'Previous', title: 'Previous (k or ←)', icon: <ChevronLeftIcon /> },
  next: { label: 'Next', title: 'Next (j or →)', icon: <ChevronRightIcon /> },
} as const;

function Step<Item>(props: {
  readonly step: keyof typeof steps;
  readonly target: Item | undefined;
  readonly link: (target: Item, props: StepLinkProps) => ReactElement;
}): ReactElement {
  const { target, link } = props;
  const { label, title, icon } = steps[props.step];
  return (
    <Tooltip text={title}>
      {(describedBy) =>
        target === undefined ? (
          <span className="icon-button disabled" aria-disabled="true">
            {icon}
          </span>
        ) : (
          link(target, {
            className: 'icon-button',
            'aria-label': label,
            'aria-describedby': describedBy,
            children: icon,
          })
        )
      }
    </Tooltip>
  );
}

export interface StepNavProps<Item> {
  readonly label: string;
  /** Where in the list: "3 of 12". */
  readonly position: string;
  readonly previous: Item | undefined;
  readonly next: Item | undefined;
  /** The link to an item, made with the props it is given. */
  readonly link: (target: Item, props: StepLinkProps) => ReactElement;
}

/** Previous and next through a list, with the place in it between them. */
export function StepNav<Item>(props: StepNavProps<Item>): ReactElement {
  const { label, position, previous, next, link } = props;
  return (
    <nav className="step-nav" aria-label={label}>
      <Step step="previous" target={previous} link={link} />
      <span className="position">{position}</span>
      <Step step="next" target={next} link={link} />
    </nav>
  );
}
