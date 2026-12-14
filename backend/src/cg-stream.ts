// CoinGecko WebSocket client for the OnchainSimpleTokenPrice channel. For every token it
// pushes the price and the liquidity reserve of the token's largest pool within seconds
// of a change; that is the rug alarm's signal.
//
// Protocol (docs.coingecko.com/websocket): subscribe to the channel, then send the list
// of "solana:<mint>" keys with action set_tokens. One socket carries up to 100 tokens.

import { config, coingeckoKey } from './config.js';

export type TokenPrice = { mint: string; priceUsd: number; reserveUsd: number; pool: string; at: number };

/**
 * One G1 message as a price, or null when a field the alarm needs is missing. The docs say
 * any G1 field may be null; Number(null) is 0, which would read as a 100% liquidity drop.
 */
export function parseG1(m: any): TokenPrice | null {
  const finite = (v: unknown) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  if (typeof m?.ta !== 'string' || !finite(m.p) || !finite(m.r) || !finite(m.t)) return null;
  return { mint: m.ta, priceUsd: Number(m.p), reserveUsd: Number(m.r), pool: m.pa, at: Number(m.t) * 1000 };
}

const CHANNEL = JSON.stringify({ channel: 'OnchainSimpleTokenPrice' });
const MAX_TOKENS = 100;
const SILENCE_MS = 35_000; // the server sends {"type":"ping"} every 10 s; it needs no answer (checked 14 Dec: open 45 s without one)

export class CoinGeckoStream {
  private ws?: WebSocket;
  private wanted = new Set<string>();
  private active = new Set<string>();
  private subscribed = false;
  private stopped = false;
  private attempt = 0;
  private lastMessageAt = 0;
  private watchdog?: ReturnType<typeof setInterval>;
  messages = 0;

  constructor(
    private onPrice: (price: TokenPrice) => void,
    private log: (line: string) => void = console.log,
  ) {}

  start() {
    this.stopped = false;
    this.connect();
    this.watchdog = setInterval(() => {
      if (this.ws && Date.now() - this.lastMessageAt > SILENCE_MS) this.ws.close();
    }, 10_000);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.watchdog);
    this.ws?.close();
  }

  /** The tokens to stream. Can be called at any time. */
  setTokens(mints: string[]) {
    if (mints.length > MAX_TOKENS) this.log(`stream: ${mints.length} tokens asked for, only the first ${MAX_TOKENS} are watched`);
    this.wanted = new Set(mints.slice(0, MAX_TOKENS));
    this.sync();
  }

  private connect() {
    // The key travels in the URL, so the URL is never logged.
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${config.coingeckoStream()}?x_cg_pro_api_key=${coingeckoKey()}`);
    } catch {
      this.log('stream: could not open the connection, retrying in 30 s');
      setTimeout(() => !this.stopped && this.connect(), 30_000);
      return;
    }
    this.ws = ws;
    this.subscribed = false;
    this.active = new Set();
    this.lastMessageAt = Date.now();
    ws.addEventListener('open', () => ws.send(JSON.stringify({ command: 'subscribe', identifier: CHANNEL })));
    ws.addEventListener('message', (event) => this.onMessage(String(event.data)));
    ws.addEventListener('error', () => undefined); // a close event follows
    ws.addEventListener('close', () => {
      if (this.ws !== ws || this.stopped) return;
      const delay = Math.min(30_000, 1_000 * 2 ** this.attempt++);
      this.log(`stream: disconnected, reconnecting in ${delay / 1000} s`);
      setTimeout(() => !this.stopped && this.connect(), delay);
    });
  }

  private onMessage(text: string) {
    this.lastMessageAt = Date.now();
    let m: any;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (m.type === 'confirm_subscription') {
      this.subscribed = true;
      this.attempt = 0;
      this.log('stream: connected to CoinGecko');
      this.sync();
    } else if (m.c === 'G1' && m.n === 'solana') {
      this.messages++;
      const price = parseG1(m);
      if (price) this.onPrice(price);
    } else if (m.type !== 'ping' && m.type !== 'welcome' && (m.error !== undefined || (m.code !== undefined && m.code !== 2000 && m.code !== 3000))) {
      // A refused subscription, a plan limit or another server notice. The key travels only
      // in the connection URL, never in a message, so the message is safe to log.
      this.log(`stream: server said ${text.slice(0, 300)}`);
    }
  }

  private sync() {
    if (!this.subscribed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const add = [...this.wanted].filter((m) => !this.active.has(m));
    const remove = [...this.active].filter((m) => !this.wanted.has(m));
    const send = (mints: string[], action: string) =>
      this.ws!.send(
        JSON.stringify({
          command: 'message',
          identifier: CHANNEL,
          data: JSON.stringify({ 'network_id:token_addresses': mints.map((m) => `solana:${m}`), action }),
        }),
      );
    if (add.length) send(add, 'set_tokens');
    if (remove.length) send(remove, 'unset_tokens');
    this.active = new Set(this.wanted);
  }
}
