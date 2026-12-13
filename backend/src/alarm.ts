// Detects a sharp fall of a value (pool liquidity, price) inside a time window.

export type Drop = { key: string; from: number; to: number; dropPct: number; windowSec: number; at: number };

export type DropOptions = {
  /** How far back the highest value is looked for. */
  windowMs: number;
  /** Report a fall of at least this many percent from the window's highest value. */
  dropPct: number;
  /** After a report, stay quiet for this long for the same key. */
  cooldownMs: number;
  /** Ignore keys whose highest value in the window is at or below this. */
  minValue?: number;
};

export class DropDetector {
  private samples = new Map<string, { at: number; value: number }[]>();
  private lastReport = new Map<string, number>();

  constructor(private options: DropOptions) {}

  /** Feed one observation. Returns a Drop when the fall crosses the threshold. */
  push(key: string, value: number, at = Date.now()): Drop | null {
    if (!Number.isFinite(value) || value < 0) return null;
    const list = this.samples.get(key) ?? [];
    list.push({ at, value });
    while (list.length > 1 && at - list[0].at > this.options.windowMs) list.shift();
    this.samples.set(key, list);

    const peak = list.reduce((max, s) => (s.value > max.value ? s : max), list[0]);
    if (peak.value <= (this.options.minValue ?? 0)) return null;
    const dropPct = (1 - value / peak.value) * 100;
    if (dropPct < this.options.dropPct) return null;

    const last = this.lastReport.get(key);
    if (last !== undefined && at - last < this.options.cooldownMs) return null;
    this.lastReport.set(key, at);
    // Start again from the new level, so one fall is reported once.
    this.samples.set(key, [{ at, value }]);
    return { key, from: peak.value, to: value, dropPct, windowSec: Math.round((at - peak.at) / 1000), at };
  }

  forget(key: string) {
    this.samples.delete(key);
    this.lastReport.delete(key);
  }
}
