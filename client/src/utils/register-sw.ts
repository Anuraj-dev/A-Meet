/** Register the service worker (installable app + offline page fallback). */
export async function registerServiceWorker(nav: Navigator, isProd: boolean): Promise<void> {
  if (!isProd || !('serviceWorker' in nav)) return;
  try {
    await nav.serviceWorker.register('/sw.js', { scope: '/' });
  } catch { /* unsupported context (e.g. private mode) — the app works without it */ }
}
