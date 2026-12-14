/**
 * Timing rules for the "New version available" notice (same rules as Viyanix's
 * client/src/utils/updateNotice.ts). Pure arithmetic, no browser APIs, so the
 * 30-minute rule can be reasoned about without waiting half an hour.
 */

/** Dismissing the notice hides it for this long, never for good. */
export const UPDATE_SNOOZE_MS = 30 * 60 * 1000;

/** Coming back to the app may ask the server for a new version at most this often. */
export const UPDATE_CHECK_THROTTLE_MS = 10 * 60 * 1000;

/** How often to look for an installed-but-waiting version (cheap: reads memory only). */
export const UPDATE_RAISE_POLL_MS = 60 * 1000;

/** Backstop network check for an app left open on screen. */
export const UPDATE_HOURLY_MS = 60 * 60 * 1000;

/** Show the notice when a newer version is waiting, unless it was dismissed less than 30 min ago. */
export function shouldRaiseUpdateNotice(o: {
  hasWaitingWorker: boolean;
  dismissedAt: number | null;
  now: number;
  snoozeMs?: number;
}): boolean {
  if (!o.hasWaitingWorker) return false;
  if (o.dismissedAt === null) return true;
  return o.now - o.dismissedAt >= (o.snoozeMs ?? UPDATE_SNOOZE_MS);
}

/** Whether coming back to the app should cost a request to the server. The first check is always allowed. */
export function shouldCheckForUpdate(o: { lastCheckedAt: number | null; now: number; throttleMs?: number }): boolean {
  if (o.lastCheckedAt === null) return true;
  return o.now - o.lastCheckedAt >= (o.throttleMs ?? UPDATE_CHECK_THROTTLE_MS);
}
