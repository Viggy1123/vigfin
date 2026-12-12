/**
 * Bitrate ladder and the "Auto" rule.
 *
 * Auto starts every video at Original (the file as-is: direct play or a cheap remux, no re-encode).
 * When playback rebuffers it measures the real connection by downloading a few MB of the file
 * through the same path, and only lowers the bitrate if the connection is actually too slow.
 * If the connection is fine, the buffering came from the server (usually a re-encode the CPU can't
 * keep up with), so Auto goes back to Original instead of forcing an even heavier re-encode.
 *
 * Resolution at a given bitrate is chosen by the Jellyfin server, not by this app, so the ladder
 * only names bitrates. The menu shows the resolution that is really playing.
 */
export const ORIGINAL = 120_000_000;
export const LADDER: { label: string; bps: number }[] = [
  { label: 'Original (no re-encode)', bps: ORIGINAL },
  { label: '60 Mbps', bps: 60_000_000 },
  { label: '40 Mbps', bps: 40_000_000 },
  { label: '20 Mbps', bps: 20_000_000 },
  { label: '15 Mbps', bps: 15_000_000 },
  { label: '10 Mbps', bps: 10_000_000 },
  { label: '8 Mbps', bps: 8_000_000 },
  { label: '6 Mbps', bps: 6_000_000 },
  { label: '4 Mbps', bps: 4_000_000 },
  { label: '3 Mbps', bps: 3_000_000 },
  { label: '2 Mbps', bps: 2_000_000 },
  { label: '1.5 Mbps', bps: 1_500_000 },
  { label: '1 Mbps', bps: 1_000_000 },
  { label: '720 kbps', bps: 720_000 },
  { label: '500 kbps', bps: 500_000 },
  { label: '250 kbps', bps: 250_000 },
];
export const shortLabel = (bps: number) =>
  bps >= ORIGINAL ? 'Original' : bps >= 1_000_000 ? `${+(bps / 1_000_000).toFixed(1)} Mbps` : `${Math.round(bps / 1000)} kbps`;

const NET_KEY = 'vigfin.autoNet';
const NET_TTL = 30 * 60_000;
/** Auto never drops below this on its own unless the measured connection is really slow. */
const FLOOR = 4_000_000;

interface NetMemo {
  cap: number;
  at: number;
}
/** Ceiling Auto should start the next video at: Original, unless a slow connection was measured in the last 30 minutes. */
export function autoCap(): number {
  try {
    const m = JSON.parse(localStorage.getItem(NET_KEY) ?? 'null') as NetMemo | null;
    if (m && Date.now() - m.at < NET_TTL) return m.cap;
  } catch {
    /* ignore */
  }
  localStorage.removeItem('vigfin.autoCap'); // old sticky cap from earlier versions
  return ORIGINAL;
}
/** Highest ladder step that fits comfortably (70%) in the measured connection. */
export function capForNetwork(netBps: number): number {
  const fit = LADDER.find((l) => l.bps <= netBps * 0.7)?.bps ?? LADDER[LADDER.length - 1].bps;
  return netBps * 0.7 >= FLOOR ? Math.max(fit, FLOOR) : fit;
}
/** One ladder step below what was streaming (used when the connection could not be measured). */
export function stepBelow(actualBps: number): number | undefined {
  const next = LADDER.find((l) => l.bps < actualBps * 0.97)?.bps;
  return next && Math.max(next, FLOOR) < actualBps * 0.97 ? Math.max(next, FLOOR) : undefined;
}
export function rememberCap(cap: number) {
  if (cap >= ORIGINAL) localStorage.removeItem(NET_KEY);
  else localStorage.setItem(NET_KEY, JSON.stringify({ cap, at: Date.now() } satisfies NetMemo));
}
/** Speed for display (never "Original"): 940 Mbps, 6.5 Mbps, 800 kbps. */
export const speedLabel = (bps: number) => (bps >= 10_000_000 ? `${Math.round(bps / 1_000_000)} Mbps` : bps >= 1_000_000 ? `${+(bps / 1_000_000).toFixed(1)} Mbps` : `${Math.round(bps / 1000)} kbps`);
