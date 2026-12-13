// The rug-alarm watcher process:  npm run watcher
// On a server it runs from the Dockerfile next to package.json.

import { coingeckoKey, config } from '../src/config.js';
import { loadLocalEnv } from '../src/local-env.js';
import { FileStore } from '../src/store.js';
import { defaultWatcherOptions, Watcher } from '../src/watcher.js';

loadLocalEnv();
coingeckoKey(); // stop right away, with a clear message, when no key is configured

// Keep running through anything unexpected. Only the message is printed, never an object.
process.on('unhandledRejection', (e) => console.error('unhandled:', e instanceof Error ? e.message : String(e)));

const options = defaultWatcherOptions();
const watcher = new Watcher(new FileStore(config.storePath()), options);
await watcher.start();
console.log(
  `watcher running: liquidity −${options.liquidityDropPct}% or price −${options.priceDropPct}% within ${options.windowMs / 1000} s raises an alert`,
);

const status = setInterval(() => console.log(`watcher: ${watcher.streamMessages} CoinGecko messages, ${watcher.alertsRaised} alerts`), 60_000);
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    clearInterval(status);
    watcher.stop();
    process.exit(0);
  });
}
