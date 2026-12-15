# Guarded

[![A guarded buy refused on-chain: the REFUSED seal from the demo video](docs/media/guarded-refused.gif)](https://youtu.be/WSS7SAjsG5A)

**Demo video (2:45, with captions):** [youtu.be/WSS7SAjsG5A](https://youtu.be/WSS7SAjsG5A)

**A buy that obeys your rules, or does not happen.**

Guarded is a native Android app for people who buy long-tail Solana tokens from their phone. Share a token address into it and you get a plain-language risk report made from CoinGecko data. Tap **Guarded buy** and a small Solana program rides in the same transaction as the swap: it checks your rules on-chain, and if the trade is unsafe, the whole transaction is undone. For tokens you hold, a rug alarm watches the pool and offers a guarded exit.

Built for the CoinGecko API × Superteam "Long Tail" hackathon, Seeker Mobile Apps track. All work is from December 2026.

| The report | Before you sign | The chain said no | Rug alarm |
|---|---|---|---|
| ![Risk report](docs/screens/02-report-pass.png) | ![Price warning](docs/screens/08-price-warning.png) | ![Chain rejected](docs/screens/11-chain-rejected-price.png) | ![Alarms](docs/screens/15-alarms.png) |

More screens, with the transactions behind them: [docs/e2e-devnet.md](docs/e2e-devnet.md).

## Status (15 December 2026)

- The guard program is **live on devnet**. It is not on mainnet.
- The backend is **live** at `https://guarded-api.onrender.com` ([health](https://guarded-api.onrender.com/api/health)): one free Render instance that runs the API and the rug-alarm watcher together, as [render.yaml](render.yaml) describes. It holds the CoinGecko key; the app holds none.
- The app runs on an Android emulator with Mobile Wallet Adapter and Fake Wallet. Guarded buys, on-chain rejections, guarded exits, the rug alarm and rule changes were all run end to end on devnet, first against a backend on the developer's machine and then against the public backend: the redesigned debug build ran all of them, and the release APKs 1.0.0, 1.1.0, 1.2.0 and 1.3.0 ran the faucet, a buy, a rejection, the rug alarm and the exit on a clean emulator; 1.3.0 also received the alarm as a push notification while it was closed. See [docs/e2e-devnet.md](docs/e2e-devnet.md).
- The **release APK is published**: [Guarded 1.3.0](https://github.com/sirius-labs-dev/guarded/releases/tag/v1.3.0) ([download](https://github.com/sirius-labs-dev/guarded/releases/download/v1.3.0/guarded-1.3.0.apk), 93 MB, for arm64 phones and x86_64 emulators). It is the redrawn interface the screenshots here show, with rug alarms as push notifications that reach a closed app (section 11 of [docs/e2e-devnet.md](docs/e2e-devnet.md)) and the fixes from a review against the official Solana Mobile and CoinGecko agent skills (section 10). The published 1.3.0 file was installed from the release page on a clean emulator with nothing but Fake Wallet, against the public backend: test funds from the faucet, a guarded buy that passed, the three prepared rejections (`MintAuthorityActive`, `HolderConcentrationTooHigh`, `PriceGapTooWide`), and the rug alarm as a push to the closed app with a guarded exit from it. Sections 7 to 10 of [docs/e2e-devnet.md](docs/e2e-devnet.md) cover the earlier releases and the debug build of the redesign.

## Judge mode: devnet mirror token

CoinGecko has data for mainnet tokens only, and Jupiter's pools do not exist on devnet. A real mainnet buy costs real money. So the app has two modes, and says which one it is in on every screen that matters.

**Judge mode (the default)** lets you watch the guard program accept and reject real transactions with test funds:

- The **report** is for the **real mainnet token**, from live CoinGecko data.
- The **buy** runs on **devnet**, against a **mirror** of that token: a devnet mint with the same decimals, and a demo pool that fills at the live Jupiter quote for the real token.
- The **guard program is the same program** either way. It reads the mirror's mint account and the demo pool's vaults on-chain, verifies the signed CoinGecko snapshot of the real token, and measures what arrived in your wallet.
- What is a stand-in: the swap leg (`programs/demo-swap`, a pool that fills at a stated price) and the quote token (**dSOL**, a mintable "demo SOL" with no value, because devnet SOL is too scarce to fill pools with).

Four prepared tokens are one tap away on the first screen:

| Scenario | Real token | What you see |
|---|---|---|
| Healthy token | TROLL | The buy goes through; the result screen lists what was checked. |
| Mint authority is live | JitoSOL | `guard_begin` reads the mint on-chain and rejects: `MintAuthorityActive`. |
| Ten wallets hold most of it | ACT | CoinGecko reports about 80% in ten wallets; `guard_begin` rejects: `HolderConcentrationTooHigh`. |
| Pool fills 30% worse than the market | CATE | The report is clean, but this demo pool cheats on the fill. `guard_end` measures what arrived and rejects: `PriceGapTooWide`. |

A rejected buy is sent without the RPC's pre-check, so it **lands on-chain** and the app links to it in Solana Explorer. The rejection is a fact of the chain, not something the app claims. It costs the network fee (0.00001 SOL) and nothing else: your funds never leave your wallet.

**Mainnet mode** is view-only: the report and a live Jupiter quote compared with CoinGecko's price. It never asks the wallet for a signature.

## How it works

One transaction, signed once in the wallet:

```text
Ed25519 verify · guard_begin · swap · guard_end        buy
Ed25519 verify · exit_begin  · swap · exit_end         sell
```

- **Read on-chain, inside the transaction:** mint authority, freeze authority, Token-2022 extensions that can block, tax or take tokens, the pool's liquidity, and what actually moved in and out of your wallet.
- **From a signed CoinGecko snapshot:** the top-10 holder share, the pool's age and the price. The program cannot call an API, so these arrive as an 80-byte message signed by an attestor. It is a receipt for what you were shown, not an oracle: your own rules account names the one key it accepts, the attestor is open source (`backend/`), the message carries a hash of the raw CoinGecko responses, and it expires after about a minute. Unknown values are encoded so that the rule fails.
- **Your rules** (minimum liquidity, minimum pool age, maximum top-10 share, maximum price gap, exit price floor) live in an account derived from your wallet. Only your wallet can change them, from the Rules tab.
- Before asking for a signature, the app compares the quote with CoinGecko's price and warns when it is past your limit.

Details: [docs/guard-program.md](docs/guard-program.md).

## How the CoinGecko API is used

The app never talks to CoinGecko directly and holds no API key: the key lives only in the backend (`backend/`), which the app calls.

| CoinGecko endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint and freeze authority, top-10 holder share, holder count, GeckoTerminal score. |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Finding the token's SOL pool with the largest reserve. |
| `GET /onchain/networks/solana/pools/{address}` | Price in SOL, reserve, pool age, buys and sells. Also turns a shared pool address into its token. |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/hour` | The 24-hour price chart in the report. |
| WebSocket `OnchainSimpleTokenPrice` | The rug alarm: price and pool reserve of every watched token. |

The same figures are used three times: shown in the report, compared with your rules before you sign, and signed into the snapshot that the guard program enforces on-chain. "Powered by CoinGecko API" is shown wherever the data is on screen. More in [backend/README.md](backend/README.md).

## How Solana Mobile is used

- Scaffolded from the official Solana Mobile template (`npx solana-mobile@latest create`, the `expo-kit-wallet` template): Expo, React Native, Solana Kit. A native Android app, not a wrapped website.
- **Mobile Wallet Adapter** connects the wallet and signs every transaction the app sends: the guarded buy, the guarded exit, and creating or changing the rules account. Tested with Fake Wallet on a clean emulator.
- **Android share target:** in any app or browser, tap Share and choose Guarded; the report for the address or link opens straight away. Pasting an address works too, and there is a QR scanner.
- **Push notifications** for rug alarms, through Expo's push service and Firebase Cloud Messaging, so an alarm reaches the phone while Guarded is closed; a tap opens the guarded exit. While the app is open it raises the alarm itself.
- **Seeker Genesis Token and `.skr` name:** a wallet that holds a Genesis Token gets a "Seeker Genesis Token" badge and more rug-alarm slots, and its `.skr` name is shown in place of its address. Nothing is locked without one. See [Seeker Genesis Token and `.skr` names](#seeker-genesis-token-and-skr-names).
- **dApp Store:** the listing, its images and the policy pages are prepared and checked; nothing is published. See [dApp Store readiness](#dapp-store-readiness).

## Seeker Genesis Token and `.skr` names

With a wallet connected, the app reads two things from **mainnet**, using the wallet's public address and nothing else. No message is signed and no transaction is sent.

| What is read | With | Result in the app |
|---|---|---|
| Does the wallet hold a Seeker Genesis Token? | `@solana-mobile/skr-genesis-token`, which checks the token's group on-chain (the template's `use-has-seeker-genesis-token` hook) | A **Seeker Genesis Token** badge on the Wallet and Alarms tabs, and **25 rug-alarm slots instead of 10** |
| The wallet's primary `.skr` name | `@solana-mobile/skr-domain` (the template's `use-get-primary-skr-domain` hook) | The name is shown in place of the address, on the Wallet tab and on the "What you sign" line of a buy or exit |

Without a Genesis Token nothing is locked: judge mode and every feature work the same, with the standard ten alarm slots. Tokens bought through the guard are always watched and use no slot. If mainnet cannot be read, the app shows no badge and the standard allowance.

<img src="docs/screens/21-seeker-verified-preview.png" alt="Wallet tab with the Seeker Genesis Token badge, in a debug preview" width="270">

*The Wallet tab in a debug build started with the preview switch (below). The emulator's wallet holds no Genesis Token, so this screen is answered from a recorded mainnet mint, and the amber line on it says so.*

How it was checked, since an emulator's wallet has neither a Genesis Token nor a `.skr` name:

- **Against mainnet (13 Dec 2026, read-only):** the same calls gave `true` for a wallet that really holds a Genesis Token and `false` for the emulator's test wallet.
- **In the tests** (`cd app && npm test`): the official packages run against a stand-in for the RPC ([`seeker-preview.ts`](app/src/features/wallet/util/seeker-preview.ts)) that returns a Genesis Token mint recorded from mainnet. The badge and the 25 slots appear; a look-alike token from another group gives no badge; a `.skr` name whose record names another owner is not shown.
- **On an emulator:** `EXPO_PUBLIC_SEEKER_PREVIEW=1 npx expo start --dev-client --clear` makes a debug build answer from that same recording. The switch only exists in debug builds: a production bundle built on 13 Dec does not contain the preview code at all.

What this check is and is not:

- It reads the address the wallet app returned when it connected. The app does not ask the wallet to sign anything to prove ownership, so the extra slots are a courtesy decided on the phone, not a gate. Solana Mobile's docs recommend Sign in with Solana plus a server-side check before giving anything of value, and a real reward would need that.
- The rug alarm still knows an installation by a random id and, for push notifications, the device's Expo push token. The wallet address is not sent to Guarded's backend for this.
- Only the primary `.skr` name is shown: the one the owner chose. A name that was merely sent to a wallet is not.

## dApp Store readiness

**Not published.** Everything the Solana Mobile Publisher Portal asks for is prepared in [`dapp-store/`](dapp-store/), and `npm run store:check` checks it against the published rules.

| Ready | Where |
|---|---|
| Listing text: name, short and long description, what's new, notes for the reviewer | [`dapp-store/listing.json`](dapp-store/listing.json) |
| Icon 512×512 (no transparency), banner 1200×600, six screenshots 1080×1920 | [`dapp-store/assets/`](dapp-store/assets/), drawn by [`make-assets.py`](dapp-store/make-assets.py) |
| Privacy policy and terms of use on public HTTPS pages | [docs/privacy.md](docs/privacy.md), [docs/terms.md](docs/terms.md) |
| The app's own icon, splash and notification icon | `app/assets/images/` |
| A check of the rules: text limits, image sizes, links, package and version, and an APK's signature, architecture and debug flag | `npm run store:check` (add `-- --online` to open the links, `-- --apk <file>` for an APK) |

<img src="dapp-store/assets/banner-1200x600.png" alt="The listing banner" width="600">

The Android package name is `io.github.siriuslabsdev.guarded`, in the app and in the listing; it cannot be changed once the app exists in the portal. The release signing key exists and is kept outside this repository.

Still open on 13 Dec 2026, as the check reports them: the support and contact email addresses and the publisher type. The signed release APK exists ([1.3.0](https://github.com/sirius-labs-dev/guarded/releases/tag/v1.3.0)); `npm run store:check -- --apk <file>` checks it against the listing, the signing certificate included.

After that, **the one step left is the submission itself**: a publisher profile with an identity check at publish.solanamobile.com, a wallet with real SOL on mainnet to mint the app's NFT, and the upload of the signed APK. That costs real SOL and has not been done. The official publishing CLI (`@solana-mobile/dapp-store-cli` 1.0.1) has no configuration file and no dry run: it only publishes a new version of an app that already exists in the portal, so there was nothing of it to run. Details: [`dapp-store/README.md`](dapp-store/README.md).

## Run it

**The quick way: install the release APK.** Download [`guarded-1.3.0.apk`](https://github.com/sirius-labs-dev/guarded/releases/download/v1.3.0/guarded-1.3.0.apk) from the [1.3.0 release](https://github.com/sirius-labs-dev/guarded/releases/tag/v1.3.0) and install it: on a phone, allow installs from unknown sources and open the file; on an emulator, `adb install guarded-1.3.0.apk`. It contains `arm64-v8a` and `x86_64`. Add a wallet (step 2 below) and go on from "Then". If the backend is asleep, the first screen says "Waking the server" for about 20 to 30 seconds.

**From source.** Needs Node 22 or newer and an Android emulator or phone. The app talks to the public backend, so no CoinGecko key is needed to try it.

**1. App:**

```bash
cd app
npm install
npm run android              # builds and installs the development client
npx expo start --dev-client
```

**2. A wallet:** any Mobile Wallet Adapter wallet set to devnet. For an emulator: `npx solana-mobile@latest device install fakewallet`.

Then: open Guarded, tap one of the four prepared tokens, tap the buy button, tap **Get test funds** (devnet SOL for fees and 10 dSOL from the judge faucet), and sign.

**Your own backend (optional).** It holds the CoinGecko key and the attestor key, so it needs a CoinGecko API key (this project was built with an Analyst key, which includes the WebSocket stream):

```bash
cd backend
npm install
cp .env.example .env.local   # fill in the CoinGecko key and an attestor key
npm start                    # the API and the rug-alarm watcher on http://localhost:8787
```

Then point the app at it: copy `app/.env.example` to `app/.env.local` (`EXPO_PUBLIC_BACKEND_URL=http://10.0.2.2:8787`, the emulator's address for your computer) and restart Metro. A rules account names the attestor it trusts, so the app asks you to save your rules again when the backend's attestor key is a different one.

The judge faucet also needs the operator key that created the devnet mirror tokens (`JUDGE_OPERATOR_SECRET`); without it the faucet is off and a wallet needs its own devnet SOL and dSOL. `npm run judge:setup` (repository root) creates a set of mirrors and pools of your own; see [backend/README.md](backend/README.md).

## Programs on devnet

| Program | Address |
|---|---|
| Guard (Anchor, `programs/guard`) | [`A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ`](https://explorer.solana.com/address/A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ?cluster=devnet) |
| Demo swap leg, devnet only (`programs/demo-swap`) | [`4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs`](https://explorer.solana.com/address/4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs?cluster=devnet) |

The mirror tokens, demo pools, dSOL mint and the devnet attestor key are listed in [`backend/judge-mode.devnet.json`](backend/judge-mode.devnet.json).

## Tests

| What | Command | Last result (13–15 Dec 2026) |
|---|---|---|
| Guard program, local validator | `npm run program:test` | 55 of 55 |
| Guard program with real Jupiter swaps on copied mainnet pools | `npm run fork:test` | passes on Meteora DLMM, Orca Whirlpool, Pump.fun AMM, Raydium CPMM |
| Backend | `cd backend && npm test` | 56 of 56 |
| App logic, instruction encoding (byte for byte against the Anchor client), the Seeker checks and the colours' contrast | `cd app && npm test` | 29 of 29 |
| dApp Store listing against the published rules | `npm run store:check` | 20 of 20, with the open items listed |
| All four scenarios on devnet with a throwaway wallet | `npm run judge:check` | every scenario as listed above |
| The app on an emulator with Fake Wallet | by hand | [docs/e2e-devnet.md](docs/e2e-devnet.md) |

## Honest limits

- Devnet only. A mainnet buy needs the guard program deployed there and Jupiter's swap in place of the demo leg; the program has been run against real Jupiter swap instructions on copied mainnet pools (`npm run fork:test`), but the app does not sign on mainnet.
- Single-pool, SOL-quoted routes only. A token whose only market is a bonding curve cannot be bought through the guard.
- CoinGecko's pool price and a real fill can differ by a few percent within a minute on a fast-moving token, so a tight price limit will sometimes reject an honest buy. The app shows the gap before you sign.
- Rug alarms arrive as push notifications, also when the app is closed. A device without Google Play services gets no push token; there the app raises alarms itself only while it runs. The backend keeps push tokens on its temporary disk: after the host restarts it, a closed app gets pushes again once it has been opened. A force-stopped app gets no pushes until it is opened (Android's rule).
- The backend runs on one free host instance that sleeps after 15 minutes without a request. The first request after that took 23 seconds when it was measured on 13 Dec 2026, and the host says it can take about a minute (the app waits up to 75 seconds and says so). The rug-alarm watcher only runs while that instance is awake, so a fall that happens while it sleeps is not noticed. Until the results on 22 Dec 2026 an external uptime monitor asks the health endpoint every 5 minutes to keep it awake, with a scheduled GitHub Actions job ([`keep-awake.yml`](.github/workflows/keep-awake.yml)) as a backup; GitHub runs scheduled jobs late or skips them, so that job alone is not enough. A cold start can still happen if the host restarts the instance.
- In judge mode the rug that sets off an alarm is staged: the demo operator pulls liquidity out of a demo pool (`npm run judge:rug`).
- A real QR code has not been scanned on the emulator; the scanner screen and its permission flow were checked.

## Layout

| Folder | What is in it |
|---|---|
| `app/` | The Android app (Expo, React Native). |
| `backend/` | Report, attestor, quotes, judge-mode faucet and the rug-alarm watcher. |
| `programs/guard/` | The guard program (Anchor). |
| `programs/demo-swap/` | The devnet swap leg. |
| `scripts/` | Deploy, devnet checks, judge-mode setup. |
| `docs/` | Program write-up, CoinGecko notes, the end-to-end run, screenshots, the privacy policy and the terms of use. |
| `dapp-store/` | The dApp Store listing: text, icon, banner, screenshots (not published). |
| `render.yaml` | How the backend is hosted: one free instance on Render. |

Licensed under the [MIT License](LICENSE).

[Powered by CoinGecko API](https://www.coingecko.com/en/api).

The interface is set in Spectral, IBM Plex Sans and IBM Plex Mono, used under the SIL Open Font License.
