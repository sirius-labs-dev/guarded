// The rug-alarm watcher: a long-running loop that follows every token someone registered.
//
// - Mainnet tokens: CoinGecko's WebSocket (OnchainSimpleTokenPrice) streams the price and
//   the liquidity reserve of the token's largest pool.
// - Devnet demo pools: CoinGecko does not index devnet, so the pool's quote vault is read
//   from the devnet RPC instead. These alarms are labelled as demo.
//
// A sharp fall raises an alert: it is stored for the app to fetch and, when the
// registration has a push token, sent as a push notification.

import { DropDetector, type Drop } from './alarm.js';
import { CoinGeckoStream, type TokenPrice } from './cg-stream.js';
import type { Cluster } from './config.js';
import { sendExpoPush, type PushMessage } from './push.js';
import { getTokenBalances } from './solana.js';
import type { Alert, Registration, Store, Watch } from './store.js';

export type WatcherOptions = {
  windowMs: number;
  liquidityDropPct: number;
  priceDropPct: number;
  cooldownMs: number;
  syncMs: number;
  devnetPollMs: number;
  /** Replaceable in tests. */
  readBalances?: (cluster: Cluster, accounts: string[]) => Promise<(bigint | null)[]>;
  push?: (messages: PushMessage[]) => Promise<unknown>;
  log?: (line: string) => void;
};

export const defaultWatcherOptions = (): WatcherOptions => ({
  windowMs: Number(process.env.ALARM_WINDOW_SEC ?? 300) * 1000,
  liquidityDropPct: Number(process.env.ALARM_LIQUIDITY_DROP_PCT ?? 25),
  priceDropPct: Number(process.env.ALARM_PRICE_DROP_PCT ?? 40),
  cooldownMs: Number(process.env.ALARM_COOLDOWN_SEC ?? 600) * 1000,
  syncMs: 10_000,
  devnetPollMs: 5_000,
});

const money = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
const minutes = (sec: number) => (sec < 90 ? `${Math.max(1, sec)} s` : `${Math.round(sec / 60)} min`);

export class Watcher {
  private registrations: Registration[] = [];
  private liquidity: DropDetector;
  private price: DropDetector;
  private stream: CoinGeckoStream;
  private timers: ReturnType<typeof setInterval>[] = [];
  private log: (line: string) => void;
  alertsRaised = 0;

  constructor(
    private store: Store,
    private options: WatcherOptions = defaultWatcherOptions(),
  ) {
    this.log = options.log ?? console.log;
    const { windowMs, cooldownMs } = options;
    this.liquidity = new DropDetector({ windowMs, cooldownMs, dropPct: options.liquidityDropPct, minValue: 0 });
    this.price = new DropDetector({ windowMs, cooldownMs, dropPct: options.priceDropPct, minValue: 0 });
    // A failure while handling one message must never stop the watcher.
    this.stream = new CoinGeckoStream((p) => void this.onPrice(p).catch((e) => this.log(`price handling failed: ${e?.message ?? e}`)), this.log);
  }

  async start() {
    await this.sync();
    this.stream.start();
    this.timers.push(setInterval(() => void this.sync().catch((e) => this.log(`sync failed: ${e.message}`)), this.options.syncMs));
    this.timers.push(setInterval(() => void this.pollDevnet().catch((e) => this.log(`devnet poll failed: ${e.message}`)), this.options.devnetPollMs));
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.stream.stop();
  }

  get streamMessages() {
    return this.stream.messages;
  }

  /** Re-reads the registrations and points the stream at the tokens they name. */
  async sync() {
    this.registrations = await this.store.list();
    const mints = new Set<string>();
    for (const r of this.registrations) for (const w of r.watches) if (w.cluster === 'mainnet') mints.add(w.mint);
    this.stream.setTokens([...mints]);
  }

  /** One price message from CoinGecko. */
  async onPrice(p: TokenPrice) {
    const reserve = this.liquidity.push(`mainnet:${p.mint}`, p.reserveUsd, p.at);
    if (reserve) await this.raise('liquidity_drop', reserve, (w) => w.cluster === 'mainnet' && w.mint === p.mint, false);
    const price = this.price.push(`mainnet:${p.mint}`, p.priceUsd, p.at);
    if (price) await this.raise('price_drop', price, (w) => w.cluster === 'mainnet' && w.mint === p.mint, false);
  }

  /** Reads the quote vaults of the registered devnet demo pools. */
  async pollDevnet(now = Date.now()) {
    const vaults = new Set<string>();
    for (const r of this.registrations) for (const w of r.watches) if (w.cluster === 'devnet' && w.quoteVault) vaults.add(w.quoteVault);
    if (!vaults.size) return;
    const list = [...vaults];
    const balances = await (this.options.readBalances ?? getTokenBalances)('devnet', list);
    for (let i = 0; i < list.length; i++) {
      if (balances[i] === null) continue;
      const drop = this.liquidity.push(`devnet:${list[i]}`, Number(balances[i]) / 1e9, now);
      if (drop) await this.raise('liquidity_drop', drop, (w) => w.cluster === 'devnet' && w.quoteVault === list[i], true);
    }
  }

  private async raise(kind: Alert['kind'], drop: Drop, matches: (w: Watch) => boolean, demo: boolean) {
    const pushes: PushMessage[] = [];
    for (const registration of this.registrations) {
      const watch = registration.watches.find(matches);
      if (!watch) continue;
      const name = watch.symbol ?? 'Your token';
      const percent = Math.round(drop.dropPct);
      const what = kind === 'liquidity_drop' ? 'liquidity' : 'price';
      const amounts =
        kind === 'price_drop'
          ? ''
          : demo
            ? ` (${drop.from.toFixed(3)} → ${drop.to.toFixed(3)} demo SOL)`
            : ` (${money(drop.from)} → ${money(drop.to)})`;
      const alert: Alert = {
        at: drop.at,
        cluster: watch.cluster,
        mint: watch.mint,
        symbol: watch.symbol,
        kind,
        dropPct: Math.round(drop.dropPct * 10) / 10,
        windowSec: drop.windowSec,
        from: drop.from,
        to: drop.to,
        title: `${name}: ${what} −${percent}% in ${minutes(drop.windowSec)}`,
        body: `${demo ? 'Devnet demo pool. ' : ''}Pool ${what} fell ${percent}%${amounts}. Tap for a guarded exit.`,
      };
      this.alertsRaised++;
      this.log(`alert for ${registration.id.slice(0, 6)}…: ${alert.title}`);
      // The push below still goes out when the alert cannot be stored.
      await this.store.addAlert(registration.id, alert).catch((e) => this.log(`could not store an alert: ${e?.message ?? e}`));
      if (registration.pushToken) {
        pushes.push({ to: registration.pushToken, title: alert.title, body: alert.body, data: { cluster: alert.cluster, mint: alert.mint, kind } });
      }
    }
    if (pushes.length) await Promise.resolve((this.options.push ?? sendExpoPush)(pushes)).catch((e) => this.log(`push failed: ${e?.message ?? e}`));
  }
}
