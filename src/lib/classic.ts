/** Link into the classic Jellyfin web UI, passed through by this server's nginx at /web. */
export function classicUrl(hash = '/home') {
  return `${location.origin}/web/#${hash}`;
}
