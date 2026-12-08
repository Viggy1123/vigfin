/**
 * Bitrate ladder and the "Auto" rule:
 * Auto plays at a remembered ceiling. When playback rebuffers, the ceiling drops to one step
 * below the bitrate that was actually streaming (so a direct-played 8 Mbps file steps to 6, not
 * 40 → 20). The ceiling is remembered per device, and after a long smooth session it is allowed
 * one step back up on the next video.
 */
export const LADDER: { label: string; bps: number }[] = [
  { label: 'Maximum (120 Mbps)', bps: 120_000_000 },
  { label: '4K · 60 Mbps', bps: 60_000_000 },
  { label: '4K · 40 Mbps', bps: 40_000_000 },
  { label: '1080p · 20 Mbps', bps: 20_000_000 },
  { label: '1080p · 15 Mbps', bps: 15_000_000 },
  { label: '1080p · 10 Mbps', bps: 10_000_000 },
  { label: '1080p · 8 Mbps', bps: 8_000_000 },
  { label: '720p · 6 Mbps', bps: 6_000_000 },
  { label: '720p · 4 Mbps', bps: 4_000_000 },
  { label: '720p · 3 Mbps', bps: 3_000_000 },
  { label: '480p · 2 Mbps', bps: 2_000_000 },
  { label: '480p · 1.5 Mbps', bps: 1_500_000 },
  { label: '480p · 1 Mbps', bps: 1_000_000 },
  { label: '360p · 720 kbps', bps: 720_000 },
  { label: '360p · 500 kbps', bps: 500_000 },
  { label: '240p · 420 kbps', bps: 420_000 },
  { label: '240p · 250 kbps', bps: 250_000 },
];
export const shortLabel = (bps: number) => (bps >= 1_000_000 ? `${+(bps / 1_000_000).toFixed(1)} Mbps` : `${Math.round(bps / 1000)} kbps`);

const CAP_KEY = 'vigfin.autoCap';
const SMOOTH_KEY = 'vigfin.autoSmooth';

/** Ceiling Auto should start the next video at. */
export function autoCap(): number {
  const cap = Number(localStorage.getItem(CAP_KEY)) || LADDER[0].bps;
  // last session ran long without buffering: allow one step back up
  if (localStorage.getItem(SMOOTH_KEY) === '1') {
    localStorage.removeItem(SMOOTH_KEY);
    const i = LADDER.findIndex((l) => l.bps === cap);
    if (i > 0) {
      localStorage.setItem(CAP_KEY, String(LADDER[i - 1].bps));
      return LADDER[i - 1].bps;
    }
  }
  return cap;
}

/** One ladder step below the bitrate that was really streaming. Returns undefined at the floor. */
export function stepBelow(actualBps: number): number | undefined {
  return LADDER.find((l) => l.bps < actualBps * 0.97)?.bps;
}
export function saveCap(bps: number) {
  localStorage.setItem(CAP_KEY, String(bps));
  localStorage.removeItem(SMOOTH_KEY);
}
export function markSmooth() {
  localStorage.setItem(SMOOTH_KEY, '1');
}
