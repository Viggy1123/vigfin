const KEY = 'vigfin.reloadedAt';

/**
 * After an update the server only has the new files, so a page that was already open can't load the parts it
 * hasn't fetched yet. Reload it once to get the new version (the player continues from the same spot).
 */
export function reloadOnUpdate() {
  addEventListener('vite:preloadError', (e) => {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return; // it didn't help: show the error instead
    e.preventDefault();
    sessionStorage.setItem(KEY, String(Date.now()));
    location.reload();
  });
}
