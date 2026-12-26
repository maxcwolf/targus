import { type CSSProperties, type ReactElement, useState } from 'react';

import { Button } from './Button.tsx';
import './SnapshotImage.css';

export interface ImageLook {
  readonly className?: string;
  readonly style?: CSSProperties;
}

export interface SnapshotImageProps {
  readonly src: string;
  readonly alt: string;
  readonly className?: string;
  readonly style?: CSSProperties;
  /**
   * How the picture itself is drawn, such as see-through or recoloured. The message in place of a
   * picture that failed has none of it, or it could not be read.
   */
  readonly look?: ImageLook | undefined;
  /**
   * Called with `src` and the image's own size in pixels once the browser has decoded it, so a
   * caller can tell what is on screen and lay it out.
   */
  readonly onLoad?: (
    src: string,
    size: { readonly width: number; readonly height: number },
  ) => void;
  /** Called with `src` when the image could not be loaded, the second attempt included. */
  readonly onError?: (src: string) => void;
  /** For the picture a page is about: loaded at once, and with a Retry button when it fails. */
  readonly main?: boolean;
}

type LoadState = 'loading' | 'loaded' | 'error';

function classes(state: LoadState, className: string | undefined): string {
  const base = state === 'error' ? 'snapshot-image image-error' : `snapshot-image is-${state}`;
  return className ? `${base} ${className}` : base;
}

function errorText(alt: string): string {
  return alt ? `Could not load the ${alt.toLowerCase()} image` : 'Could not load this image';
}

function ImageError(
  props: Pick<SnapshotImageProps, 'alt' | 'className' | 'style'> & {
    readonly onRetry: (() => void) | undefined;
  },
): ReactElement {
  const text = errorText(props.alt);
  return (
    <span className={classes('error', props.className)} style={props.style}>
      <span role="img" aria-label={text}>
        {text}
      </span>
      {props.onRetry ? (
        <Button size="small" onClick={props.onRetry}>
          Retry
        </Button>
      ) : null}
    </span>
  );
}

function LoadingImage(props: SnapshotImageProps): ReactElement {
  const { src, alt, className, style, look, onLoad, onError, main = false } = props;
  const [state, setState] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(1);
  const tryAgain = (): void => {
    setAttempt(attempt + 1);
    setState('loading');
  };
  if (state === 'error') {
    return <ImageError {...props} onRetry={main ? tryAgain : undefined} />;
  }
  return (
    <img
      // A new element per attempt: setting the same `src` again would not ask the server again.
      key={attempt}
      src={src}
      alt={alt}
      loading={main ? 'eager' : 'lazy'}
      draggable={false}
      className={classes(
        state,
        look?.className ? `${className ?? ''} ${look.className}` : className,
      )}
      style={{ ...style, ...look?.style }}
      onLoad={(event) => {
        setState('loaded');
        const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
        onLoad?.(src, { width, height });
      }}
      onError={() => {
        if (attempt === 1) {
          tryAgain();
          return;
        }
        setState('error');
        onError?.(src);
      }}
    />
  );
}

/**
 * One screenshot. Lazy unless it is the page's `main` picture, because a build page can reference
 * many. A new `src` gets a new `<img>`, so the browser never keeps painting the previous picture
 * while the next one downloads; until it has loaded the element is a neutral placeholder. One that
 * fails is asked for once more, and then says so.
 */
export function SnapshotImage(props: SnapshotImageProps): ReactElement {
  return <LoadingImage key={props.src} {...props} />;
}
