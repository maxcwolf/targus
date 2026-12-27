const pad = (value: number): string => String(value).padStart(2, '0');

/** `-06:00` for the 360 minutes `getTimezoneOffset` answers there. */
function offsetText(minutes: number): string {
  const total = Math.abs(minutes);
  return `${minutes > 0 ? '-' : '+'}${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/**
 * The time to pin in the status bar: 9:41. An iPad shows the date beside it, which would change
 * every image each day, so it gets a day too, with the Mac's own offset on that day: `simctl` turns
 * any other into another time, and refuses a day without one (ADR 0069).
 */
export function statusBarTime(
  isIpad: boolean,
  timeZoneOffset: number = new Date(2007, 0, 9).getTimezoneOffset(),
): string {
  return isIpad ? `2007-01-09T09:41:00.000${offsetText(timeZoneOffset)}` : '9:41';
}
