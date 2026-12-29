import type { Page, Request } from 'playwright-core';

/** Requests that last as long as the page wants them to; waiting for them would never end. */
const endless: ReadonlySet<string> = new Set(['websocket', 'eventsource', 'media', 'ping']);

/** Follows a page's requests, to tell when the network is quiet. */
export class NetworkWatch {
  private readonly open = new Set<Request>();
  private onChange: () => void = () => undefined;

  constructor(page: Pick<Page, 'on'>) {
    page.on('request', (request) => {
      if (endless.has(request.resourceType())) return;
      this.open.add(request);
      this.onChange();
    });
    const ended = (request: Request): void => {
      this.open.delete(request);
      this.onChange();
    };
    page.on('requestfinished', ended);
    page.on('requestfailed', ended);
  }

  /** Resolve once nothing has been under way for `quietMs`, or after `timeoutMs`. */
  async whenQuiet(quietMs: number, timeoutMs: number): Promise<void> {
    let quiet: NodeJS.Timeout | undefined;
    let limit: NodeJS.Timeout | undefined;
    await new Promise<void>((resolve) => {
      limit = setTimeout(resolve, timeoutMs);
      this.onChange = () => {
        clearTimeout(quiet);
        if (this.open.size === 0) quiet = setTimeout(resolve, quietMs);
      };
      this.onChange();
    });
    this.onChange = () => undefined;
    clearTimeout(quiet);
    clearTimeout(limit);
  }
}
