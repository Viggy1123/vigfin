/**
 * Address a TV should fetch video from. An HTTPS page can't load a plain HTTP address (the browser blocks it),
 * so there the TV gets the page's own address instead of the LAN one.
 */
export async function tvOrigin() {
  const { lanOrigin } = await appConfig();
  return location.protocol === 'https:' && lanOrigin.startsWith('http:') ? location.origin : lanOrigin;
}

let cfg: Promise<{ lanOrigin: string }> | null = null;
/** Runtime config served by nginx (/config.json). Falls back to the current origin in dev. */
export function appConfig() {
  cfg ??= fetch('/config.json')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((c: { lanOrigin?: string }) => ({ lanOrigin: c.lanOrigin || location.origin }));
  return cfg;
}
