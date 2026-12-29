export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger';
export type ButtonSize = 'small' | 'medium' | 'large';

export interface ButtonStyle {
  readonly variant?: ButtonVariant | undefined;
  readonly size?: ButtonSize | undefined;
}

/** The classes of a button, for a link that has to look like one (`<Link className={…}>`). */
export function buttonClass({ variant = 'default', size = 'medium' }: ButtonStyle = {}): string {
  return ['button', variant, size]
    .filter((name) => !['default', 'medium'].includes(name))
    .join(' ');
}
