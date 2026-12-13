# End to end on devnet, with Fake Wallet (13 December 2026)

The app was run on a clean Android 16 emulator (Pixel 7 profile, no Play Store) with **Fake Wallet** from the Solana Mobile catalog as the Mobile Wallet Adapter wallet, against the backend running locally and the guard program on **devnet**. Every transaction below was built by the app, signed in Fake Wallet and sent by the app. The links open them in Solana Explorer.

Wallet used: `HuYwsnRY7UiNXFgGDTayX1ZRySYGFDDnHHN5mYfFG9eS` (a test account generated inside Fake Wallet).

## 1. A guarded buy that passes

Healthy token (TROLL). The report passes all rules, the quote is 0.5% from CoinGecko's price, the wallet signs one transaction, and the result screen lists what the guard program checked.

- Transaction: [`5Q59bnFN…usW5WuL7`](https://explorer.solana.com/tx/5Q59bnFN22kHR97DTSGth6Z86dompqCiz9BLWWMdSmVVGtptVLtvZTsgXj74n1dtvY6qPAox2jFv2nNgusW5WuL7?cluster=devnet) (success)
- The very first buy of this wallet also created its rules account and its token account in the same transaction: [`Wi22wimZ…BfZoU82u`](https://explorer.solana.com/tx/Wi22wimZ3TAoTd1Ub87E1DD2NSbNrfcGpE3fM333FArrUSMFfRmnnZhG1KRDQxwE8Tsn7d13yV23SG9BfZoU82u?cluster=devnet)

| Four prepared tokens | The buy screen | Fake Wallet signs | Bought |
|---|---|---|---|
| ![Scenarios](screens/06-scenarios.png) | ![Buy](screens/07-guarded-buy.png) | ![Wallet](screens/09-wallet-sign.png) | ![Bought](screens/10-bought.png) |

## 2. A buy the chain rejects, on purpose

"Pool fills 30% worse than the market" (CATE). The report is clean. The buy screen warns that the price is about 30% over CoinGecko's and past the 5% limit; the button becomes "Send it anyway: let the chain decide". The transaction is sent without the RPC's pre-check, so it lands on-chain and fails there.

- Transaction: [`2kiRz7ZT…rFWDy1Za`](https://explorer.solana.com/tx/2kiRz7ZTU7BZHX53MiWFyJw1Aq25CzCzy8NxWoUjXmgHotR2KtoprA4KU6tdjYqWtsx4tFmFwXNRoGtPrFWDy1Za?cluster=devnet): failed in instruction 4 (`guard_end`) with custom error **6018, `PriceGapTooWide`**
- The app read the error code from the transaction and showed: "The price was 30.3% above CoinGecko's … Your money did not move", with the fee paid (0.00001 SOL) and the explorer link.

| The warning before signing | The chain's verdict |
|---|---|
| ![Warning](screens/08-price-warning.png) | ![Rejected](screens/11-chain-rejected-price.png) |

Other rejections from the same session:

| Scenario | Stopped in | Program error | Transaction |
|---|---|---|---|
| Mint authority is live (JitoSOL) | `guard_begin`, before the swap | 6000 `MintAuthorityActive` | [`42ivpjD3…rWMsfgUR`](https://explorer.solana.com/tx/42ivpjD3AtBaoEq5ey7VPce8uGkwPqp4DYbHdQ6rAy1fWjSR7ytDdkDi2ZSs5qweHCjDPq3ZF8DYt3QJrWMsfgUR?cluster=devnet) |
| Pool fills 30% worse (CATE), earlier runs | `guard_end`, after the swap | 6018 `PriceGapTooWide` | [`4V31MwKM…tCyNHSGE`](https://explorer.solana.com/tx/4V31MwKMeeQadnTHRZCNLx8mjbx6esKYu8TsLXuotZB7VZsGQUPDRBicQ4Kty1zNGzvpPxZmxANJaxbVtCyNHSGE?cluster=devnet), [`7b45biRR…QY8HiBaZ`](https://explorer.solana.com/tx/7b45biRR5zbXmtZduNm9FBF3H8AeZ97Hf9yGSq7fpAbnWmaUY8DYomPcopGaALZpzHAzPPx5VUFc6n6QY8HiBaZ?cluster=devnet) |

![Mint authority](screens/12-chain-rejected-mint.png)

## 3. Your own rules, changed on-chain

In the Rules tab the top-10 limit was lowered from 50% to 30% and saved: a transaction signed in Fake Wallet. The healthy token, whose ten largest wallets hold 30.2%, then failed the report, and the same buy that passed in step 1 was rejected on-chain. The rules were set back to the defaults afterwards.

| Step | Transaction |
|---|---|
| `update_rules`: top-10 limit to 30% | [`4F21KAUF…fZdnLbE8`](https://explorer.solana.com/tx/4F21KAUFrwXyuo7GmffZWqGXr87aETPWccRCUmEczcb7Xy2HENUGHEVRz1ivNxSMEtHaTA5SkEfpjoTQfZdnLbE8?cluster=devnet) |
| The buy, now rejected in `guard_begin` with 6016 `HolderConcentrationTooHigh` | [`2rhSdfXi…jGoFgmnp`](https://explorer.solana.com/tx/2rhSdfXiAP21gjXaJUnN67AfJJk4rmvEJzzW3hkg3KcqL4j9VTJD3GJbf7SdvNKUEiBmpTywT6grJjn5jGoFgmnp?cluster=devnet) |
| `update_rules`: back to the defaults | [`2fmxZvTt…huk3HEHD`](https://explorer.solana.com/tx/2fmxZvTtCywxJjFbPiVWL6jnAhWWshzFPTW9WYe8q3BkPgYFujXLN9vCg3rPZt5bLVo6iT2okegEt2cvhuk3HEHD?cluster=devnet) |

| The Rules tab | Saved | The same buy, rejected by the new limit |
|---|---|---|
| ![Rules](screens/16-rules.png) | ![Saved](screens/17-rules-saved.png) | ![Own rule](screens/18-chain-rejected-own-rule.png) |

## 4. Rug alarm and guarded exit

After a guarded buy the app registered the token with the alarm service by itself (its devnet demo pool, and the real token on CoinGecko's stream). The demo operator then pulled 60% of the pool's quote side (`npm run judge:rug -- --scenario healthy --percent 60`). Within about 30 seconds the watcher raised the alarm, the app fetched it and showed a notification. Tapping the notification opened the guarded exit, which was signed and passed. The liquidity was put back afterwards (`--restore`).

| Step | Transaction |
|---|---|
| Guarded buy | [`4VTto4tA…HuRC1z6y`](https://explorer.solana.com/tx/4VTto4tApPThnwpTJYUT5Ds67VFeA6U9DS6qXQYjTXAWLERhoDgWxKkhdYCQgaPzwycfJ2qgyyBEDZ7jHuRC1z6y?cluster=devnet) |
| The operator pulls liquidity (13,688 → 5,475 dSOL) | [`5zQGbazV…xCh84Ln3`](https://explorer.solana.com/tx/5zQGbazVSNurXn9ajc876QZWMECojLbJyYxjDinGdpKxsceLz2BmHKdKUkKu16c948n2AvmmPpgQ2K7CxCh84Ln3?cluster=devnet) |
| Guarded exit, from the notification | [`3AT3aCeR…B5jSeNeY`](https://explorer.solana.com/tx/3AT3aCeRJWqGnj8qAvLRs1XCFbAWJPAdeX2bdfF2kZgfWCQjw8XBE52xrNuKmzeCVyV1isuGAxnN3FjQB5jSeNeY?cluster=devnet) |
| The operator puts the liquidity back | [`58Uh8BFi…NL8ymw33`](https://explorer.solana.com/tx/58Uh8BFiVCrzvdZg3Cm5vbrqBQumBzfmHX7WceehSZRKPeQWsi4nLRmY9LpBK3sR3B5PQ1CCm8trVxHFNL8ymw33?cluster=devnet) |

An earlier guarded exit, started from the result screen: [`5zeuKJzS…5oAkQ5YD`](https://explorer.solana.com/tx/5zeuKJzSHrcwSo4hXR29m6JMxzGZu6Nyi9rCjYAw3NQTC46K1gaLDjLc3kDPBBXxWrzeVJxYTFZB61AG5oAkQ5YD?cluster=devnet).

| The notification | The Alarms tab | Sold |
|---|---|---|
| ![Notification](screens/14-alarm-notification.png) | ![Alarms](screens/15-alarms.png) | ![Exit](screens/13-guarded-exit.png) |

## 5. Mainnet mode is view-only

Switched to Mainnet on the first screen, the report shows a live Jupiter quote next to CoinGecko's price and no buy button.

![Mainnet](screens/19-mainnet-view-only.png)

## 6. The same, against the public backend

Later on 13 December the backend went live at `https://guarded-api.onrender.com`, and the app's default address became that one. With no backend running on the computer, the same debug build and the same Fake Wallet account did three things again:

- **Report:** TROLL opened with "Passes all of your rules" and CoinGecko's price and chart.
- **A guarded buy that passes:** 0.1 dSOL for 290.06 mirror TROLL, the price 0.48% from CoinGecko's against a limit of 5%. [Transaction](https://explorer.solana.com/tx/5QC8efLx7Ufn5h2LfjV4ZHYHhtKmDawGNz1X7EuHqHBzLdmAmv14kWittv59Zd8sxhu5FoDRPRrp135xD2dggEDo?cluster=devnet).
- **A buy the chain rejects:** JitoSOL, shared into the app as an address and sent anyway. `guard_begin` refused it with `MintAuthorityActive (6000)`; only the network fee left the wallet. [Transaction](https://explorer.solana.com/tx/zozPJyxgkqup3nGWhZbPfnEPWrfQGbNf4RkXRL7TjStNfUxpMg6WjnTyLLLdvwGZGAnfTJTergG4zAbc6jpkYmH?cluster=devnet).

Guarded exits, the rug alarm and rule changes were not repeated against the public backend.

## 7. The release APK on a clean emulator

Still on 13 December, the release build (version 1.0.0, `arm64-v8a` and `x86_64`, not debuggable) was installed on a new emulator profile that had nothing on it but Fake Wallet. No development server and no local backend were running; the app talked to the public backend only.

- **Cold start:** 2.3 seconds to the first screen. The backend was asleep: the "Waking the server" notice showed from second 7, and the four prepared tokens were there at about second 25.
- **Test funds:** Fake Wallet made a new account for this install (`FJfVJj2rGEJ8YT4aNQ2hgKaiZRBALHTVQFdhJfLMdMyL`); it got 0.015 devnet SOL and 10 dSOL from the faucet in about 10 seconds.
- **A guarded buy that passes:** TROLL, 0.1 dSOL for 290.06 mirror TROLL; the rules account was created in the same transaction. [Transaction](https://explorer.solana.com/tx/teVZ3NuwTevhSsZ1HShoHfQPcLf2ieaGiJp6nHeBzTxNAHqKwZsP4v8KcyUXr3XDSCtpVjH5NACGpX9YVHQA5vP?cluster=devnet).
- **A buy the chain rejects:** with the app closed, the JitoSOL address was shared into it and the report opened directly. Sent anyway, `guard_begin` refused it with `MintAuthorityActive (6000)`. [Transaction](https://explorer.solana.com/tx/4mKFLJ5RbPRnaBsA6JFQ92dHTMGucQgNeQR9yLXQmRaP6DamLEK2Nq6sAnip8y9E4tgHBstMznRPGmLo87QS25LG?cluster=devnet).
- **Rug alarm and guarded exit:** the operator pulled 60% of the liquidity out of the demo pool. The alarm was in the app 18 seconds later, and as an Android notification. The guarded exit started from the alarm sold the position for 0.1004 dSOL. [Transaction](https://explorer.solana.com/tx/49w21Fy7QFWg8EpRmPLbFgh6iiRTf2TiqiE1onqrNKSvgUoLv2gLCfDTMCv4mmgsEKs4UywsF2iRVxmY8tSCp3yp?cluster=devnet). The pool was restored afterwards.

That run showed one fault: Settings said "v0.0.0". It was fixed, the APK was built again and signed with the release key, and that file is the one in the [1.0.0 release](https://github.com/sirius-labs-dev/guarded/releases/tag/v1.0.0). The published file was then installed on the same clean emulator: it starts in 1.7 seconds, loads the prepared tokens and the TROLL report from the public backend, shows a live quote, connects to Fake Wallet, shows "v1.0.0" in Settings and opens a shared address from a cold start. No buy was sent with the published file itself.

## What was not covered

- A real QR code was not scanned (the emulator's camera shows a test scene). The scanner screen, its permission explanation and the system dialog were checked.
- Sections 1 to 6 used the debug build through the Expo development client. The grey gear button in the screenshots belongs to that client and is not part of the app. Section 7 used the release APK.
- The `x86_64` half of the release APK was built but not run: the test computer runs arm64 emulators only.
- For sections 1 to 5 the backend ran on the same computer as the emulator. Section 6 repeats the core of it against the public backend.
- One attempt failed before sending: the emulator lost DNS for a moment right after returning from the wallet. Nothing had been sent. Sending and confirming now retry, because once the wallet has signed, sending the same bytes again is harmless.

## Do it again

```bash
cd app && npx expo start --dev-client
```

Open the app, pick a prepared token, buy, sign in the wallet. The app uses the public backend; to run your own, see "Run it" in the [README](../README.md). To stage a rug for a token the wallet holds (operator key needed): `npm run judge:rug -- --scenario healthy --percent 60`, then `npm run judge:rug -- --scenario healthy --restore`.
