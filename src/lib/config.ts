let cfg: Promise<{ lanOrigin: string; publicOrigin: string }> | null = null;
/** Runtime config served by nginx (/config.json). Falls back to the current origin in dev. */
export function appConfig() {
  cfg ??= fetch('/config.json')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((c: { lanOrigin?: string; publicOrigin?: string }) => ({ lanOrigin: c.lanOrigin || location.origin, publicOrigin: (c.publicOrigin || '').replace(/\/$/, '') }));
  return cfg;
}

const answers = (base: string) =>
  fetch(`${base}/System/Info/Public`, { signal: AbortSignal.timeout(2500), cache: 'no-store' }).then(
    (r) => r.ok,
    () => false,
  );

/**
 * Base address a TV fetches video from during AirPlay. The TV uses its own connection, so names that only this
 * device knows (Tailscale, local DNS) are no good to it:
 * - at home: the LAN address
 * - away from home (the LAN address doesn't answer): the public address, if one is configured
 * - on an HTTPS page: never a plain HTTP address, because the browser blocks it there
 * The public address is used without /jf, which works whether it leads to Vigfin or straight to Jellyfin.
 */
export async function tvBase() {
  const { lanOrigin, publicOrigin } = await appConfig();
  const lan = `${lanOrigin}/jf`;
  if (location.protocol === 'https:' && lanOrigin.startsWith('http:')) {
    return publicOrigin && location.hostname.endsWith('.ts.net') ? publicOrigin : `${location.origin}/jf`;
  }
  if (!publicOrigin || (await answers(lan))) return lan;
  return (await answers(publicOrigin)) ? publicOrigin : lan;
}
