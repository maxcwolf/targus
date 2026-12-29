/** Whether the app has gone since it connected, for those who ask and those who wait for it. */
export class Departure {
  /** The app had connected and is gone. */
  isGone = false;
  /** Resolves when the app goes; a new one after `startAnew`. */
  announced: Promise<void> = Promise.resolve();
  private announce = (): void => undefined;

  constructor() {
    this.renew();
  }

  /** The app is gone; `isExpected` when that is no news to those who wait. */
  leave(isExpected: boolean): void {
    this.isGone = true;
    if (!isExpected) this.announce();
  }

  /** Before the app is started again: one that is gone may go once more. */
  startAnew(): void {
    if (!this.isGone) return;
    this.isGone = false;
    this.renew();
  }

  private renew(): void {
    this.announced = new Promise((resolve) => {
      this.announce = resolve;
    });
  }
}
