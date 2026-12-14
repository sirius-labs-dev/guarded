# Guarded: the Android app

The app of [Guarded](../README.md). Native Android, built with Expo and React Native from the official Solana Mobile
template (`npx solana-mobile@latest create`, `expo-kit-wallet`), with [@solana/kit](https://www.solanakit.com/) and
[@wallet-ui/react-native-kit](https://wallet-ui.dev/) for Mobile Wallet Adapter.

## Screens

| Tab | What it does |
|---|---|
| **Guard** | Paste, scan or share a token address; the risk report; guarded buy and guarded exit; the result, with the chain's verdict and an explorer link. |
| **Alarms** | The tokens being watched and the rug alarms raised for them, each with a guarded exit. Ten alarm slots, 25 for a wallet with a Seeker Genesis Token. |
| **Rules** | Your limits as they stand in your rules account on-chain; changing them is a transaction your wallet signs. |
| **Wallet** | Connect, balance and activity (from the template), and the network to use. The wallet's `.skr` name in place of its address, and a "Seeker Genesis Token" badge when it holds a Seeker Genesis Token (both read on mainnet, nothing signed). |
| **Settings** | The network in use, the app's version and the guard program's devnet address. There is one dark theme, so no appearance setting. |

Feature code is in `src/features/guard`; routes are in `src/app`.

## Run it

The app needs the Guarded backend (`../backend`): it holds the CoinGecko key, so the app has none.

```bash
npm install
npm run android               # builds and installs the development client
npx expo start --dev-client   # start with --clear after changing styles
```

- **Backend address:** `EXPO_PUBLIC_BACKEND_URL`, read in `src/features/core/config.ts`. The default is the
  public backend, `https://guarded-api.onrender.com`. For a backend on your own computer, copy `.env.example`
  to `.env.local`: `http://10.0.2.2:8787` is an Android emulator's address for the computer it runs on.
  A request waits up to 75 seconds, because a free host that went to sleep needs a while for its first answer
  (23 seconds when measured; the host says about a minute); after 4 seconds the app shows "Waking the server"
  over whatever screen is open.
- **Seeker preview:** an emulator's wallet holds no Seeker Genesis Token and no `.skr` name. Start Metro with
  `EXPO_PUBLIC_SEEKER_PREVIEW=1 npx expo start --dev-client --clear` and a debug build answers those two
  reads from a recorded mainnet mint, so the "Seeker Genesis Token" badge, the `.skr` name and the larger alarm
  allowance can be seen. Debug builds only; the Wallet tab says when it is on. See
  `src/features/wallet/data-access/mainnet-rpc.ts`.
- **Wallet:** any Mobile Wallet Adapter wallet on devnet. On an emulator:
  `npx solana-mobile@latest device install fakewallet`.
- **Share target:** in another app, Share → Guarded. From a computer:
  `adb shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '<token address>' <package>`.

## How a guarded buy is built

`src/features/guard/data-access/trade.ts` asks the backend for a fresh signed CoinGecko snapshot and a quote, then puts
these instructions into one transaction (`src/features/guard/util/guard-instructions.ts`):

```text
[create token account] [init_rules]  Ed25519 verify  guard_begin  swap  guard_end
```

The wallet signs it through Mobile Wallet Adapter. The app then sends it without the RPC's pre-check, so a transaction
the guard rejects still lands on-chain, reads the program's error code from the result and explains it
(`src/features/guard/util/guard-errors.ts`).

## Checks

```bash
npm test                              # 29 tests: rules, instruction bytes, trade outcomes, alarms, Seeker, design tokens
npx tsc --noEmit
npx eslint src tests --max-warnings 0
npx prettier --check src tests
```

The instruction encoders are tested byte for byte against fixtures made with the program's Anchor client
(`tests/fixtures/guard-instructions.json`).

## Notes

- The release APK is built from this folder (`cd android && ./gradlew assembleRelease`, for `arm64-v8a` and `x86_64`) and then signed with the release key, which is kept outside the repository. The published file is on the [releases page](https://github.com/sirius-labs-dev/guarded/releases). The development client is for development only.
- The Android package id is `io.github.siriuslabsdev.guarded`.
- `.skr` and Seeker Genesis Token lookups read mainnet through the public RPC, whichever cluster is selected.
  They use the connected wallet's public address only; nothing is signed. That RPC turns requests away now
  and then: the app retries twice, and without an answer shows no badge.
- The icons in `assets/images/` are drawn by `../dapp-store/make-assets.py`.
