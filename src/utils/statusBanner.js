// Decides which single top-of-screen status banner to show.
// Only one banner may be visible at a time: they all sit fixed at the top
// of the screen, so rendering two of them stacks them on top of each other.

// How long the device must stay offline before the offline banner appears.
// iOS fires offline/online in quick succession when switching between Wi-Fi
// and mobile data, which used to flash banners for a connection that never
// really dropped.
export const OFFLINE_GRACE_MS = 2000;
export const OFFLINE_BANNER_MS = 5000;
export const BACK_ONLINE_MS = 3000;

export function pickStatusBanner({
  isOnline,
  showOfflineBanner = false,
  showBackOnline = false,
  isSyncing = false,
  queuedRequests = 0,
  isSlowConnection = false,
}) {
  if (!isOnline) return showOfflineBanner ? 'offline' : null;
  if (isSyncing) return 'syncing';
  if (showBackOnline) return 'back-online';
  if (queuedRequests > 0) return 'queued';
  if (isSlowConnection) return 'slow';
  return null;
}
