/** Link into the classic Jellyfin web UI (same host, port 8096). */
export function classicUrl(hash = '/home') {
  return `${location.protocol === 'https:' ? 'http:' : location.protocol}//${location.hostname}:8096/web/#${hash}`;
}
