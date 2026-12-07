let cfg: Promise<{ lanOrigin: string }> | null = null;
/** Runtime config served by nginx (/config.json). Falls back to the current origin in dev. */
export function appConfig() {
  cfg ??= fetch('/config.json')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((c: { lanOrigin?: string }) => ({ lanOrigin: c.lanOrigin || location.origin }));
  return cfg;
}
