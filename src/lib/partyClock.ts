/**
 * The server's clock, as seen from here. Phones and TVs are often seconds off, so nobody's own clock can be used
 * to agree on "play at this moment". Each ping measures the difference; the ones with the shortest round trip are
 * the most accurate, so those win. They are kept for minutes, because loading video makes every ping slow for a while.
 */
export class PartyClock {
  private samples: { offset: number; rtt: number; at: number }[] = [];
  private base = 0;
  offset = 0;
  rtt = 100;

  constructor(
    private mono: () => number = () => performance.now(),
    private wall: () => number = () => Date.now(),
  ) {
    this.base = this.wall() - this.mono();
  }

  /** Monotonic, so the device correcting its clock in the middle of a movie changes nothing. */
  local = () => this.mono() + this.base;
  now = () => this.local() + this.offset;

  add(sent: number, server: number) {
    const back = this.local();
    const rtt = back - sent;
    if (rtt < 0 || rtt > 30_000) return;
    this.samples = [...this.samples.filter((s) => back - s.at < 5 * 60_000), { offset: server - (sent + rtt / 2), rtt, at: back }].slice(-100);
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
    this.offset = best.reduce((n, s) => n + s.offset, 0) / best.length;
    this.rtt = this.rtt * 0.7 + rtt * 0.3;
  }

  /** Some devices stop the monotonic clock while asleep. True when that happened: measure again. */
  slept() {
    const drift = this.wall() - this.local();
    if (Math.abs(drift) < 400) return false;
    this.base += drift;
    this.samples = [];
    return true;
  }
}
