import { Component, type ErrorInfo, type ReactNode } from 'react';

/** What the app reports to the CLI when a story throws while rendering. */
export interface StoryErrorReport {
  readonly storyId: string;
  readonly message: string;
  readonly stack: string | null;
  readonly componentStack: string | null;
}

export interface TargusErrorBoundaryProps {
  readonly storyId: string;
  readonly report: (error: StoryErrorReport) => void;
  readonly children?: ReactNode;
}

/**
 * The message to report: never empty, since the CLI cannot submit an error result without one.
 * A story may throw `new Error()`, or a value whose string is empty.
 */
function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.trim() !== '') return message;
  return error instanceof Error
    ? `${error.name} thrown with no message`
    : 'the story threw an empty value';
}

/** The boundaries whose story has thrown. */
const failed = new Set<TargusErrorBoundary>();

/**
 * Render every story that has thrown once more. Storybook's `forceRemount` hands a story its context
 * again but keeps what React has mounted, and so the failed boundary too.
 */
export function retryFailedStories(): void {
  for (const boundary of [...failed]) boundary.retry();
}

interface TargusErrorBoundaryState {
  readonly failed: boolean;
}

/**
 * Per-story error boundary. Storybook RN's own boundary only logs, so the channel says
 * `storyRendered` for a story that shows an error box (docs/capture-spike.md). This one reports the
 * error once and renders nothing, so the CLI records an error instead of a snapshot.
 */
export class TargusErrorBoundary extends Component<
  TargusErrorBoundaryProps,
  TargusErrorBoundaryState
> {
  override state: TargusErrorBoundaryState = { failed: false };
  private reported = false;

  static getDerivedStateFromError(): TargusErrorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    if (this.reported) return;
    this.reported = true;
    failed.add(this);
    this.props.report({
      storyId: this.props.storyId,
      message: messageOf(error),
      stack: error instanceof Error ? (error.stack ?? null) : null,
      componentStack: info.componentStack ?? null,
    });
  }

  override componentWillUnmount(): void {
    failed.delete(this);
  }

  /** Forget the error: what the story does now is reported anew. */
  retry(): void {
    failed.delete(this);
    this.reported = false;
    this.setState({ failed: false });
  }

  override render(): ReactNode {
    return this.state.failed ? null : (this.props.children ?? null);
  }
}
