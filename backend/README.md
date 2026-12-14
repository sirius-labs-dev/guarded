# Guarded backend

The server side of Guarded. It does three things:

1. **Risk report** (`GET /api/report`): asks CoinGecko about a token and turns the answer into plain-language checks for the app.
2. **Attestor** (`GET /api/attest`): signs an 80-byte snapshot of the same CoinGecko figures. The guard program checks that snapshot on-chain, inside the swap transaction.
3. **Rug alarm** (part of `npm start`): follows held tokens on CoinGecko's WebSocket and raises an alert when a pool's liquidity or price falls sharply.

The CoinGecko API key lives only here. The app never holds it and it is not in the APK.

**Status (13 Dec 2026):** live at `https://guarded-api.onrender.com`, as one free web service on Render that `../render.yaml` describes (see "Hosting"). Everything below also runs on a developer machine against the live CoinGecko API.

## Endpoints

| Method and path | What it returns |
|---|---|
| `GET /` | What this address is, for someone who opens it in a browser: the service's name and version, one line of description, links to the repository and the latest release, and the health path. Fixed text only: no key and nothing about the host. |
| `GET /api/health` | Whether a CoinGecko key is configured, the attestor's public key for each cluster, whether the watcher runs in this process and how long the process has been up. |
| `GET /api/report?mint=<token or pool>` | The risk report: checks with a status (`ok`, `warn`, `danger`, `unknown`), one sentence each; the price with 24 hourly closes for a chart; the pool and the holders; and `facts`, the figures the app compares with the user's rules. A pool address is accepted too and resolves to the token that pool trades. Cached for 15 seconds. |
| `GET /api/attest?mint=<token>&cluster=mainnet[&pool=<pool>]` | The signed snapshot: `message` (80 bytes, base64), `signature`, the `attestor` key, the decoded `fields` and the `raw` CoinGecko responses. Never cached. |
| `GET /api/attest?cluster=devnet&scenario=<id>` | Judge mode: the snapshot for a scenario. It carries the real token's CoinGecko figures and names the token's devnet mirror, taken from the registry and never from the request. |
| `GET /api/quote?mint=<token>&amount=<units in>&side=buy\|sell` | What the swap would get on the real token's mainnet market: Jupiter's live quote for a direct route, or CoinGecko's pool price when Jupiter cannot quote. With `scenario=<id>` instead of `mint`, the quote for that judge-mode scenario. |
| `GET /api/scenarios` | Judge mode: the devnet mirror tokens, demo pools, demo quote token and the devnet attestor key. Public addresses only. |
| `POST /api/faucet` | Judge mode, body `{ address }`: devnet SOL for fees (once per wallet) and demo quote tokens. |
| `POST /api/watch` | Body `{ id, pushToken?, watches: [{ cluster, mint, symbol?, quoteVault? }] }`. Replaces the tokens this installation wants an alarm for. The answer includes `rules`: the falls the watcher treats as a rug. |
| `DELETE /api/watch?id=<id>` | Forgets the installation. |
| `GET /api/alerts?id=<id>[&since=<ms>]` | The alarms raised for this installation, and `registered`: false when the backend no longer knows it (after a restart without a persistent disk), so the app registers again. |

`id` is a random string the app makes up once. No wallet address is sent to the backend.

Every check in the report names the CoinGecko endpoint its figure came from and says how it is enforced:

| `enforced` | Meaning |
|---|---|
| `live` | The guard program reads it from the chain inside the transaction (mint authority, freeze authority, Token-2022 extensions, pool liquidity). The report shows CoinGecko's value and, for the mint, what the mint account itself says; the chain decides. |
| `attested` | The guard program checks it from the signed snapshot (top-10 holder share, pool age, price). |
| `info` | Shown to the user only. |

Missing data is reported as `unknown`, never as safe.

The report also reads the token's mint account from a Solana RPC (`getAccountInfo`, mainnet, read-only) and applies the guard program's own rules to it (`src/mint.ts` mirrors `programs/guard/src/token.rs`): whether a mint or freeze authority is live, and whether a Token-2022 extension could block, tax or seize tokens (transfer hook, transfer fee, permanent delegate, non-transferable, pausable, frozen by default). When the mint cannot be read, those checks say `unknown`.

## Judge mode (devnet)

CoinGecko has data for mainnet tokens only, and Jupiter's pools do not exist on devnet. So that a judge can still watch the guard program accept and reject real transactions with test funds, each scenario pairs a **real mainnet token** with a **devnet mirror** of it:

- The report and the signed snapshot are made from the real token's live CoinGecko data.
- The buy runs on devnet against the mirror: a mint with the real token's decimals and a demo pool (`programs/demo-swap`) that fills at the live quote for the real token.
- The guard program is the same one in both cases, and it reads the mirror's mint and the demo pool's vaults on-chain exactly as it would read a real token's.

The scenarios (`judge-mode.devnet.json`, created by `npm run judge:setup` in the repository root):

| Scenario | Real token | What happens on devnet |
|---|---|---|
| `healthy` | TROLL | The buy passes. |
| `mint-authority` | JitoSOL | The mirror's mint authority is live, as the real token's is: `guard_begin` rejects with `MintAuthorityActive`. |
| `top-holders` | ACT | CoinGecko reports that ten wallets hold about 80%: `guard_begin` rejects with `HolderConcentrationTooHigh`. |
| `price-gap` | CATE | The token is fine, but this demo pool fills 30% worse than the live quote: `guard_end` measures what arrived and rejects with `PriceGapTooWide`. |

The demo pools' quote token is **dSOL**, a mintable stand-in for SOL with no value, because real devnet SOL is too scarce to fill pools with. The faucet sends 0.015 devnet SOL for fees once per wallet and 10 dSOL, and tops the dSOL up when a wallet runs low. A judge needs about 0.002 SOL: on 13 Dec a fresh wallet created its rules account, ran all four scenarios and a guarded exit, and had spent 0.0019 SOL.

What keeps the faucet from being emptied, strongest first:

- **Once per wallet, read from the chain:** a wallet that already holds a dSOL account has claimed.
- **A daily total, read from the chain:** every first claim carries a memo, and before paying another the faucet counts its own first claims of the last 24 hours (20 by default, `FAUCET_DAILY_FIRST_CLAIMS`). Only transactions the faucet itself paid for count, so a memo written by someone else adds nothing. If that history cannot be read or checked, nothing is paid. Neither of these two needs a database, and neither starts again when the process restarts.
- **Per caller and per wallet, in memory:** 6 claims a day from one network address (`FAUCET_CLAIMS_PER_IP_PER_DAY`), 10 requests a minute, and a minute between two claims of one wallet. These start again when the process restarts.

`npm run judge:check` (repository root, backend running) plays a judge with a throwaway wallet: faucet, rules account, all four scenarios and a guarded exit, on devnet. Result on 13 Dec 2026: every scenario behaved as listed above.

## How the CoinGecko API is used

| CoinGecko endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint and freeze authority, top-10 holder share, holder count, GeckoTerminal score, creator holdings, launchpad state. |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Finding the token's SOL pool with the largest reserve. |
| `GET /onchain/networks/solana/pools/{address}` | Price in SOL, reserve, pool age, buys and sells, locked liquidity. Also used to turn a shared pool address into its token. |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/hour` | The last 24 hourly closing prices, for the small price chart in the report. |
| WebSocket `OnchainSimpleTokenPrice` (`wss://stream.coingecko.com/v1`) | The rug alarm: price and pool reserve of every watched token, pushed within seconds of a change. |

All responses carry `attribution: "Powered by CoinGecko API"` for the app to show next to the data.

## The attestation

The guard program cannot call an API, so the figures that only CoinGecko has reach it as a signed message. It is a receipt for what the user was shown, not a price oracle:

- The user's own on-chain rules account names the one key whose snapshots it accepts. `/api/health` shows that key.
- Whatever can be read on-chain is read on-chain by the program and is not taken from the snapshot.
- The snapshot carries a hash of the raw CoinGecko responses, and the responses are returned next to it, so anyone can check that the figures match.
- It expires after 150 slots (about a minute).
- Unknown values are encoded so that a rule on them fails: an unknown holder share is sent as 100%, an unknown pool age as 0, which never satisfies an age rule.
- The attestor refuses (an error, no signature) when CoinGecko does not know the token or the pool, has no price, or the pool does not pair the token with SOL.

Layout, little-endian (`src/attestation.ts`, shared with the tests of the program):

| Bytes | Field |
|---|---|
| 0–31 | Token mint |
| 32–39 | Expiry slot |
| 40–47, 48–55 | Price as a fraction: this many lamports buy this many smallest token units |
| 56–57 | Top-10 holder share, in basis points |
| 58–61 | Pool creation time (Unix seconds) |
| 62 | Share of sells among the last hour's trades, in percent |
| 63 | GeckoTerminal score |
| 64–79 | First 16 bytes of SHA-256 over the raw CoinGecko response bodies, joined by a line break |

To check a snapshot by hand: verify `signature` over `message` with the `attestor` key (Ed25519), then compare bytes 64–79 with the hash of `raw[0].body + "\n" + raw[1].body`.

## The rug alarm

The watcher is a long-running loop. `npm start` runs it inside the API's process; `npm run watcher` runs it on its own.

- **Mainnet tokens:** one CoinGecko WebSocket connection streams the price and the reserve of the largest pool of every registered token (up to 100 per connection).
- **Devnet demo pools:** CoinGecko does not index devnet, so the pool's quote vault is read from the devnet RPC every 5 seconds. These alerts are labelled as demo.
- **Rule:** an alert is raised when liquidity falls 25% or more, or the price 40% or more, from the highest value of the last 5 minutes. After an alert the same token stays quiet for 10 minutes. All four numbers are settings (`.env.example`).
- **Delivery:** the alert is stored for `GET /api/alerts`. The app asks for new alerts every 10 seconds while it runs and raises a local notification itself, so no push service is needed. When an installation registered an Expo push token, the alert is also sent through Expo's push service; the current app build registers none.

The API and the watcher share registrations and alerts through one JSON file (`.data/store.json`), so no database is needed. On a host without a persistent disk that file is gone after every restart. `GET /api/alerts` then answers `registered: false` and the app sends its watch list again. The 5-minute window starts afresh too, so a fall that happened while the host was asleep is not noticed. Another kind of store can be put behind the `Store` interface (`src/store.ts`); on serverless functions, which share no disk, `POST /api/watch` answers 501.

## Run it locally

Needs Node 22 or newer.

```bash
cd backend
npm install
cp .env.example .env.local   # then fill in the key and an attestor key
npm start                    # the API and the rug-alarm watcher on http://localhost:8787
npm test                     # 53 tests, no network needed
```

An attestor key is any Solana keypair, for example `solana-keygen new -o attestor-devnet.json`; point `ATTESTOR_SECRET_DEVNET_FILE` at it. Use a different key for each cluster.

```bash
curl "http://localhost:8787/api/report?mint=<token address>"
curl "http://localhost:8787/api/attest?cluster=devnet&scenario=healthy"
```

## Tested against the guard program

From the repository root, with the backend running:

```bash
ATTEST_URL=http://localhost:8787 GUARD_SO=target/deploy-v3/guard.so npm run fork:test
```

This copies real mainnet pools into a local VM and sends guarded transactions that contain Jupiter's real swap instruction and the snapshot this backend signed. The user's rules trust only the backend's key. Result on 13 Dec 2026, against the same program build that is deployed on devnet:

| Step | Expected | Pump.fun AMM, Meteora DLMM, Orca Whirlpool, Raydium CPMM |
|---|---|---|
| Snapshot signed by another key | `BadAttestationSigner` | rejected on all four |
| Backend snapshot used one slot after it expired | `AttestationExpired` | rejected on all four |
| Rule: pool must be older than it really is | `PoolTooYoung` | rejected on all four |
| Rule: top-10 share must be below the real figure | `HolderConcentrationTooHigh` | rejected on all four |
| Rules the token really meets, buy | pass | passed on all four |
| Guarded exit | pass | passed on all four |
| USDC (its mint authority is live) | `MintAuthorityActive` | rejected |

25 of 25 steps matched in one run. Transactions were 875 to 1,021 bytes. The tokens are whatever is trending at the time, so the pools differ from run to run.

## Hosting

Deployed on 13 Dec 2026 at `https://guarded-api.onrender.com` (Render, free web service, Frankfurt, Node 22), from `../render.yaml`:

- **One process:** `npm start` (`src/server.ts --watcher`) serves the API and runs the watcher, sharing the file store. `../render.yaml` describes it as one free web service on Render; nothing else is needed.
- **What a free instance means:** it sleeps after 15 minutes without a request, and its disk is not kept. The first request after 17 idle minutes took 23 seconds when measured (the process had restarted; the next request took a quarter of a second); the host says waking can take about a minute. The app waits for the first answer and says the server is waking; it registers its alarms again when the backend has forgotten them.
- **Settings:** see `.env.example`. On a host, `COINGECKO_API_KEY`, `ATTESTOR_SECRET_DEVNET` and `JUDGE_OPERATOR_SECRET` are environment secrets. `ATTESTOR_SECRET_MAINNET` is left unset: the app does not sign on mainnet. Nothing secret is in this repository.
- **Other shapes:** the files in `api/` are standard `Request` to `Response` handlers, so they can run as serverless functions, but the in-memory limits and the file store do not hold there. `Dockerfile` describes the watcher alone as a container; that image has not been built.

Checked on the live address on 13 Dec 2026:

- `/api/health` names the devnet attestor `GpERZDuP6yTRf2mccbNNaahFfARBuVEuuXoGxd8eBTAY`, the key the devnet rules accounts trust, and no mainnet attestor.
- Report, snapshot (the signature verified off the host under that key, expiry about 150 slots ahead), quote, scenarios and alerts all answer; a bad address gets 400. The answers were searched for the CoinGecko key and for both signing keys (as base58, hex, base64 and number array), and the host's log for anything shaped like them: none.
- The faucet reports that its key matches the registry's operator (`faucetEnabled` in `/api/scenarios`). A wallet that had already claimed was refused twice with 409, from the chain's state, and the faucet's balance did not change. Later that day two fresh wallets on a clean emulator got their first claim from this host, each in a few seconds: [first](https://explorer.solana.com/tx/3991i6oRLr1W6SuQb8L7zKTdbpKMxKwyHWTBpHofRri7gg52YHsH7GjNhxGjC1rrksHgYwgZeZNMuTY7hABfMs11?cluster=devnet), [second](https://explorer.solana.com/tx/5UwXEYE7vo7FzEbgm6CwNG4ZW1BPugvodwCfrAqa3YERHTaKDMtktpisaaJHyGaHvGyCnRnkxE5ynaoyeFdAcmL1?cluster=devnet).
- From the app on an emulator: a guarded buy that passed ([transaction](https://explorer.solana.com/tx/5QC8efLx7Ufn5h2LfjV4ZHYHhtKmDawGNz1X7EuHqHBzLdmAmv14kWittv59Zd8sxhu5FoDRPRrp135xD2dggEDo?cluster=devnet)) and one the chain rejected with `MintAuthorityActive` ([transaction](https://explorer.solana.com/tx/zozPJyxgkqup3nGWhZbPfnEPWrfQGbNf4RkXRL7TjStNfUxpMg6WjnTyLLLdvwGZGAnfTJTergG4zAbc6jpkYmH?cluster=devnet)), both with snapshots this host signed.

## Limits

- Only tokens with a SOL pool that CoinGecko indexes can be attested. Tokens still on a launchpad bonding curve are reported but not guardable.
- CoinGecko's pool price and the executed price can differ by a few percent within a minute on fast-moving tokens. The snapshot uses the freshest pool price CoinGecko serves and expires quickly. The app compares the swap quote with CoinGecko's price on the trade screen (refreshed every 15 seconds) and again, with a new snapshot, when the user taps buy, and warns before the wallet opens when the gap is past the user's limit.
- The snapshot names the token, not the pool. The program separately binds the measured vaults to the pool the swap really used.
- The faucet stops rather than guesses: someone who floods its address with look-alike memo transactions (more than 40 unchecked ones in a day) can keep it closed, though not empty it. It reads its history from the public devnet RPC, so it is also closed while that RPC does not answer.
- The endpoints are public and unauthenticated. Caching keeps repeated requests from spending API credits, and each network address gets 60 requests a minute on the endpoints that use CoinGecko. Those counters are held in memory and start again when the process restarts. The caller's address comes from the header the host's proxy writes. Checked on the live host: requests that carried made-up `True-Client-IP`, `X-Real-IP` and `X-Forwarded-For` headers were still counted as one caller and refused after the limit, and a request that carries its own `CF-Connecting-IP` is refused by Cloudflare, in front of Render, before it reaches the backend.
