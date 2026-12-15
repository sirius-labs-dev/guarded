# End to end on devnet, with Fake Wallet (13–14 December 2026)

The app was run on a clean Android 16 emulator (Pixel 7 profile, no Play Store) with **Fake Wallet** from the Solana Mobile catalog as the Mobile Wallet Adapter wallet, against the backend running locally and the guard program on **devnet**. Every transaction below was built by the app, signed in Fake Wallet and sent by the app. The links open them in Solana Explorer.

Wallet used: `HuYwsnRY7UiNXFgGDTayX1ZRySYGFDDnHHN5mYfFG9eS` (a test account generated inside Fake Wallet).

The pictures on this page were taken again on the evening of 13 December, after the interface was redrawn (section 8), on the same emulator with the same wallet. A picture shows the same step as the text beside it, with the amounts and the transaction of that later run; section 8 lists those transactions.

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

## 8. The redesigned interface

On the evening of 13 December every screen was redrawn: one dark theme, plain sections instead of cards, and a seal at the three moments where a decision is stated (the report's verdict, a buy the chain stopped, a trade that went through). What the app does was not changed. The debug build was then run again on the same emulator, with the same Fake Wallet account, against the public backend.

| Step | Result | Transaction |
|---|---|---|
| Guarded buy of TROLL | passed: 0.1 dSOL for 288.33 mirror TROLL, the price 0.56% from CoinGecko's | [`5RpeaLgh…v8iRA67j`](https://explorer.solana.com/tx/5RpeaLghJznVHQkb5xLUYQpJZDwwPWBhGpqvsAgPT2N3P135tcC6mbN18MavJEFF5CdwV1TjkZjmRNC7v8iRA67j?cluster=devnet) |
| JitoSOL, sent anyway | stopped in `guard_begin`: 6000 `MintAuthorityActive` | [`yDwS6AKL…Y6WpA8uE`](https://explorer.solana.com/tx/yDwS6AKL4EFzWmC4zeJCwKqZtKP5FcS5Dh4dvCGtDVNsNAXUNJ5QKKAX1HKd1jSjeDdmVqC3UhN6cdFY6WpA8uE?cluster=devnet) |
| CATE, sent anyway | stopped in `guard_end`: 6018 `PriceGapTooWide`, 30.1% above CoinGecko's price | [`2ZkRt3FA…XrNzcaEE`](https://explorer.solana.com/tx/2ZkRt3FAqn4rc2CeY7thiAbNLtuTDJjnW7FYHQniDXmXKvGwk3bA3SWJDEF83Gh5A1PovTEc81E5KeoJXrNzcaEE?cluster=devnet) |
| `update_rules`: top-10 limit to 30% | saved | [`qqyDfmHX…YwFazEBt`](https://explorer.solana.com/tx/qqyDfmHX3xibakGoQpWwpLEWd3X5XyMMaNVUxHxEiLYTn2ZLu6VQ8d3a8eZGyUKh9r7bieXuWiHwk9bYwFazEBt?cluster=devnet) |
| TROLL again | stopped in `guard_begin`: 6016 `HolderConcentrationTooHigh` | [`zw9y4gNA…fNtorGw5`](https://explorer.solana.com/tx/zw9y4gNAsaiFDrzwLTwNaRAWUQyM1EcLejd6ZGoG4JCwWhAo5jeqAnMN98Y2tXnwQHiKZN5G9RYR685fNtorGw5?cluster=devnet) |
| `update_rules`: back to the defaults | saved | [`5F54Se1i…3ZKUAH7K`](https://explorer.solana.com/tx/5F54Se1i168wbwB6Rm9i7wtnLHrjQWbfXJB1kpg2Dn94cHSpgqahTLw42EH9ntgxgKJiCcRJLUhcUWKN3ZKUAH7K?cluster=devnet) |
| The operator pulls 60% of the demo pool's liquidity | the alarm was in the app, and in Android's notifications, about 12 seconds later | [`3iGg5qt6…wJMV3cUo`](https://explorer.solana.com/tx/3iGg5qt6RLMtx9opRFB317tN612Qf9vKKD3wbCwbWr8pZx4g4YyUGpHf1ZZ6m1hc8WNfJ64nVmEe1ocjwJMV3cUo?cluster=devnet) |
| Guarded exit, from the alarm | passed: 1,158 mirror TROLL for about 0.4 dSOL | [`w3fve77h…Rj87g88P`](https://explorer.solana.com/tx/w3fve77hfsfhRU9yPZgwsw1rxDJ3gJF2fHaBLWSMR1BDnLVgjd92uxkiJ2JPSVYrMQvik8YCbrpaabRRj87g88P?cluster=devnet) |
| The operator puts the liquidity back | restored | [`5szbC4pW…fXWdUZo4`](https://explorer.solana.com/tx/5szbC4pWkKD9FGQyH478aPHMcmBBshTJGrtgcprFez4pd8F3suiP29aGzsBaH9biDSkFNCoZZwKfGuTjfXWdUZo4?cluster=devnet) |

| The first screen | A report that fails | The sell screen | While the backend wakes |
|---|---|---|---|
| ![Entry](screens/01-entry.png) | ![Blocked](screens/04-report-blocked.png) | ![Sell](screens/22-guarded-exit-screen.png) | ![Waking](screens/20-server-waking.png) |

For the last picture the report request was held back for nine seconds on the test computer; a backend that is waking up produces the same notice.

The run showed two faults, and both were fixed:

- A button with an icon could lose the last word of its label when its screen was drawn a second time ("Try to buy it anyway" became "Try to buy it"). The label now fills the button, with the icon inside the text.
- After an exit that sold more of a token than this install had seen being bought (the wallet still held some from before a reinstall), a later buy of that token was not picked up by the rug alarm. The count of what is held now stops at zero.

With both fixes in, the core was run once more:

| Step | Result | Transaction |
|---|---|---|
| Guarded buy of TROLL | passed: 0.1 dSOL for 287.82 mirror TROLL | [`3he2XT4c…RcmR5Hib`](https://explorer.solana.com/tx/3he2XT4cefwZmwiYUjZPgYxw6kYviwRfz7ZqnNtqie8aRctwoZXJa5iip9osWvscj6gUSkdNTqXKRvbNRcmR5Hib?cluster=devnet) |
| JitoSOL, sent anyway | stopped in `guard_begin`: 6000 `MintAuthorityActive` | [`2pYAY1oe…ZXsMxfEY`](https://explorer.solana.com/tx/2pYAY1oe6MmXc7wjeuHx74fF8gsVbFpPx6HLqdtAbgF7qgsctZ1PtupasHgZBnUxtBX5W8YdYfWqW1yjZXsMxfEY?cluster=devnet) |
| The operator pulls 60% of the demo pool's liquidity | the newly bought TROLL was watched by itself; the alarm came about 12 seconds later | [`3ND2eoMk…K4b79Kkf`](https://explorer.solana.com/tx/3ND2eoMkuGabok1j6hDJx4kBq9bqPbH18ufjFmvHos1gQaDt4EEePvWug9dDLRCHvHFh3FUmQ6ujNZ4sK4b79Kkf?cluster=devnet) |
| Guarded exit, from the alarm | passed: 287.82 mirror TROLL for 0.09962 dSOL | [`s2Adr3ff…m7UpQTeH`](https://explorer.solana.com/tx/s2Adr3ffdQ4KZYQSrVQP99uRpK2SatSK9Qix5moLgv675arbS9rKsYphnEZj57KA6wteKjTaJaKqz4Bm7UpQTeH?cluster=devnet) |
| The operator puts the liquidity back | restored | [`9zRyTBm3…pmed95nh`](https://explorer.solana.com/tx/9zRyTBm3HnCExqU5NohAr5vvf6KvwKFHTCMbC6jRvDKY6a8drwmn9X1mzzJW3Zz6LHzE7BUtzCMzNkSpmed95nh?cluster=devnet) |

## 9. The release APK 1.1.0 on a clean emulator

The redesigned app was then built as a release (version 1.1.0, version code 2, `arm64-v8a` and `x86_64`, not debuggable), signed with the same release key as 1.0.0 and installed over 1.0.0 on the clean emulator profile of section 7, which has nothing on it but Fake Wallet. No development server and no local backend were running.

- **Cold start:** 1.3 seconds to the first screen. The backend was asleep: the "Waking the server" notice showed, and the four prepared tokens were there at about second 21.
- **Test funds:** the Fake Wallet account of that install had none; "Get test funds" brought 0.015 devnet SOL and 10 dSOL in about 3 seconds. [`5UwXEYE7…eFdAcmL1`](https://explorer.solana.com/tx/5UwXEYE7vo7FzEbgm6CwNG4ZW1BPugvodwCfrAqa3YERHTaKDMtktpisaaJHyGaHvGyCnRnkxE5ynaoyeFdAcmL1?cluster=devnet)
- **A guarded buy that passes:** TROLL, 0.1 dSOL for 286.61 mirror TROLL; the rules account was created in the same transaction. [`yWAhMPfb…j3k52cQZ`](https://explorer.solana.com/tx/yWAhMPfbTWb1rUadUWmENTimjvipZ17y5euRNeeCZPMk63Wgz82BEj3vaVaEo8HQSeqzmpoQiY3zfxuj3k52cQZ?cluster=devnet)
- **A buy the chain rejects:** with the app closed, the JitoSOL address was shared into it and the report opened directly. Sent anyway, `guard_begin` refused it with `MintAuthorityActive (6000)`. [`2gtLK7gW…WfGf33pC`](https://explorer.solana.com/tx/2gtLK7gWBAbhVaamx8Sj5qtfjZcaSD3cH5FadJfndS656HzYk5ZMcQEpF7YyCe2b72LfDK5fheRjMvY5WfGf33pC?cluster=devnet)
- **Rug alarm and guarded exit:** the operator pulled 60% of the demo pool's liquidity ([`2w9n4Hyf…sdRsHXYc`](https://explorer.solana.com/tx/2w9n4HyfvfwYUsFWWeH8mjiFmFXfQR4i7dRhfCHQCVS2yHnH2qUUNHLdA9XJVmChkVrTZwBmAozpXwUBsdRsHXYc?cluster=devnet)); the alarm was in the app and in Android's notifications about 15 seconds later. The guarded exit started from the alarm sold the position for 0.0996 dSOL. [`5dCb91Q8…UAAs4aQv`](https://explorer.solana.com/tx/5dCb91Q8o7VtB5Q4yL2WTk4pM32HESxNfmrfi66ntaTWGBAU56yhE8s7uiJFM7jjdBf3SE7btm2po1r2UAAs4aQv?cluster=devnet) The pool was restored afterwards: [`5HGruWjw…QY5GqdNA`](https://explorer.solana.com/tx/5HGruWjwXNTTniciKkWH5tKhTLgM3gBiZk4xZnhB2P35Rnepj9UebXTgBbWCYZTdMTXAPFWtnGrgLSG9QY5GqdNA?cluster=devnet).
- Settings shows "Guarded v1.1.0". The app wrote no error to the system log.

That signed file is the one in the [1.1.0 release](https://github.com/sirius-labs-dev/guarded/releases/tag/v1.1.0) (SHA-256 `2209bbfac2c3bdd800bd1d17f1a8d7ef7b0e6c6ad632c859170f3dda4c12a0e5`).

## 10. The release APK 1.2.0 on a clean emulator

1.2.0 (version code 3) changes what a review against the official Solana Mobile and CoinGecko agent skills found: the wallet badge reads "Seeker Genesis Token" (the token is read on the phone without a signed sign-in), the attribution reads "Powered by CoinGecko API", the Mobile Wallet Adapter identity is `https://guarded-seeker.vercel.app` with an icon (the site serves `/.well-known/assetlinks.json` for the release certificate), R8 keep rules for Mobile Wallet Adapter, and the template's developer tools are closed in the release build. It was built for `arm64-v8a` and `x86_64`, signed with the same key and installed over 1.1.0 on the clean emulator:

- The TROLL report opened from the start screen; a guarded buy passed (295.12 mirror TROLL for 0.1 dSOL). [`3iLnuaYX…hA4CUEYY`](https://explorer.solana.com/tx/3iLnuaYX7x1uLRLptTuEXU1AjeNjdbaW29ju6XM2U9maZSBd3ALtZuEAfmQp9Xu7Be6uyzdEwmm5njEThA4CUEYY?cluster=devnet)
- With the app stopped, the JitoSOL address was shared in; the report opened directly, and the buy sent anyway was refused on-chain with `MintAuthorityActive (6000)`; the wallet's dSOL did not change. [`KUCXrhmw…Fh5X2mrx`](https://explorer.solana.com/tx/KUCXrhmwrchGMjZFwSbfmos7eGh3W3cGikUGNzy7u6NRW6D3ZL3gy776Lkt6wGnHkszJJRkT2eXbHNpFh5X2mrx?cluster=devnet)
- `guarded://tools` lands on the start screen; Settings shows "Guarded v1.2.0"; no error in the system log.

On 15 December 2026 (UTC) the full flow was run once more with the published 1.2.0 file on the same clean emulator, against the public backend only. Fake Wallet's data and the app's data were cleared first, so the wallet was a new account (`89BLzsZ2xbJF3ags17TWRqDGeDd16LUAc131Sk4rgd2b`) and the app had no history:

- **Connect:** Fake Wallet showed the app's identity as "Verification successful".
- **Test funds:** a first faucet claim under the limits raised on 14 December (20 first claims a day, 6 per network address) brought 0.015 devnet SOL and 10 dSOL. [`4Pd4Zbut…tGxbgn4g`](https://explorer.solana.com/tx/4Pd4ZbutSuSvLJyn5S5KgugPCMRh332p9C2bZDXPRkyWygY15QHAjRp4jnSdAYrBoJ1Nb2htX3uXgM47tGxbgn4g?cluster=devnet)
- **A guarded buy that passes:** TROLL, 0.1 dSOL for 291.81 mirror TROLL; the rules account was created in the same transaction. [`62pVuuKq…3NKDuUuR`](https://explorer.solana.com/tx/62pVuuKq8zjTkcWekNYjDUVDJrEVHWSmomhgDo1m1t3ygGR5nLkWRT7YRktgDx8ee2JPW7nsu13vvPZ3NKDuUuR?cluster=devnet)
- **A buy the chain rejects:** with the app stopped, the JitoSOL address was shared in; the report opened directly, and the buy sent anyway was refused with `MintAuthorityActive (6000)`. [`5TYSd5yZ…zYbZTcaG`](https://explorer.solana.com/tx/5TYSd5yZPh3ASscscA4JxW7dt8eDC7oo3cHvqPKbDaBzZby8Z8XwbqiLxB2MZgsbAHJ3kvz39dCMdDpVzYbZTcaG?cluster=devnet)
- **Rug alarm and guarded exit:** the operator pulled 60% of the demo pool's liquidity ([`42xhZzyn…nYVVVtkz`](https://explorer.solana.com/tx/42xhZzynUeHwJyVyoL4o9AL4NEDwtZJ5X2u2s9miAPd4F2z14q3kGXxXiVnYRhiHfzvseLBJ6zvNmxzMnYVVVtkz?cluster=devnet)); the alarm was in the app and in Android's notifications about 14 seconds later. The guarded exit started from the alarm sold the 291.81 TROLL for 0.0996 dSOL. [`4Yb83D4k…5fTJtokG`](https://explorer.solana.com/tx/4Yb83D4kfaeevmDP594LMghpTBEmwMWLeC1FKwoERBcSYi7CPvUJ4aJqRxsXoodaMAhL7cxQWmRyAX9M5fTJtokG?cluster=devnet) The pool was restored afterwards: [`4jKbfEN8…X8yiVMxM`](https://explorer.solana.com/tx/4jKbfEN8mWVAUB4xuvVRo6Eu3G6hymbs8UAgmjWyvrbw5ufZ7eYGDDiMN7rMqu55gYiBrZjxmUsuttcKX8yiVMxM?cluster=devnet).
- Settings shows "Guarded v1.2.0"; no error in the system log.

The signed file is the one in the [1.2.0 release](https://github.com/sirius-labs-dev/guarded/releases/tag/v1.2.0) (SHA-256 `7d286d79ed3ff0c2f3ffefee5cbd939ea9f879d9c7fb676872df41c06c8a68f3`).

## 11. The release APK 1.3.0 on a clean emulator: alarms as push notifications

1.3.0 (version code 4) sends rug alarms as push notifications, so they reach a closed app. The app asks Expo for a push token once notifications are allowed and sends it with its watch list; the backend pushes each alarm through Expo's push service, which delivers it with Firebase Cloud Messaging on the app's `rug-alarms` channel. While the app is open it still raises the alarm itself and hides the push copy; a tap on an alarm that opened the closed app goes to the guarded exit. The Firebase service-account key that Expo uses to send pushes is stored at Expo only: it is in neither the repository nor the APK (the APK was searched for it). The file was built for `arm64-v8a` and `x86_64`, signed with the same key and installed over 1.2.0 on the clean emulator, which has Google Play services. The public backend only.

First run, on 15 December 2026 (UTC), with Fake Wallet's and the app's data cleared (new wallet `5owMNiccoaY6wGxP8npmFEcy3EfiFQEb1zNbDJFEdWg3`):

- **Test funds:** a first faucet claim, 0.015 devnet SOL and 10 dSOL. [`3zK5ZaUe…E68mo7mh`](https://explorer.solana.com/tx/3zK5ZaUexkcSWkdTKaKWG97boBVip93oHX61dz2JsoskWozMsFe6NqpnRFcXHgt4iBzRSvrP8xTCHaSqE68mo7mh?cluster=devnet)
- **A guarded buy that passes:** TROLL, 0.1 dSOL for 292.68 mirror TROLL. [`2f788o2b…tdYEdJnf`](https://explorer.solana.com/tx/2f788o2bpcbiMYepRWfJ3HJL7YhxKccNNynP9WDRZKDyLgHiFAbPwEqxkxxdiHA2ScMFvBFpXQm3L4Y4tdYEdJnf?cluster=devnet)
- **A buy the chain rejects:** with the app stopped, JitoSOL was shared in and the buy sent anyway was refused with `MintAuthorityActive (6000)`. [`2CyNYVF3…kw1Uqckf`](https://explorer.solana.com/tx/2CyNYVF3jMCQdvxsKuSHZFJA328o829PEdAdXsZe99ZZa3H8TDPxd7FJGPMoorTqkXeKKCnneVmfFLkikw1Uqckf?cluster=devnet)
- The Alarms tab said "Alarms arrive as push notifications, also when Guarded is closed": the push token had reached the backend.
- **Push to a closed app:** the app was sent to the background and its process ended (`am kill`; no process left). The operator pulled 60% of the demo pool ([`GxuT5kYK…JDpywS41`](https://explorer.solana.com/tx/GxuT5kYKMMaoqJfKfbT2NRWc2jiwGZN6VqBnH8abVptBvvmQRtjrmBJp1ad9RDv15Ko7TQkxUMr2H7zJDpywS41?cluster=devnet)); 7 seconds later Android showed the alarm, posted by Firebase Cloud Messaging on the `rug-alarms` channel. A tap opened Guarded on the guarded exit of TROLL, which sold the 292.68 TROLL for 0.0999 dSOL. [`3TnxzWHU…aTvGmQNL`](https://explorer.solana.com/tx/3TnxzWHU8DC8zNsDp98NRvQ9FgUy1XNR54d8YQEXryKiS7MSxBixLMCj5bMgYmMpopu3B3Dg4VRiCYtdaTvGmQNL?cluster=devnet) Pool restored: [`X5YmfEM1…2s1t3Fef`](https://explorer.solana.com/tx/X5YmfEM159FFEdaWjTkr6cMpA76prCRYtmcyVFKWGwRWbtM4XiAk8yr5f86w7kG166cnsrobEU7Sv8w2s1t3Fef?cluster=devnet).
- Found in this run: once the tap had opened the app, the app raised the same alarm a second time as its own notification. Fixed in the final file: the app skips an alarm whose push is still shown or was just tapped.

Second run, with the final file (the fix included), installed over the first with the same wallet:

- **A guarded buy that passes:** TROLL, 0.1 dSOL for 291.33 mirror TROLL. [`5fjq5kGy…mrQfqe6r`](https://explorer.solana.com/tx/5fjq5kGyJs9K7mN3FmfUcXjFnMyy9Pxj4GQix7YBiqF6GxGpGRwSvDiMCXuWircjxpcNk8jqs7xECZLQmrQfqe6r?cluster=devnet)
- **A buy the chain rejects:** JitoSOL shared into the stopped app, refused with `MintAuthorityActive (6000)`. [`2WjzdGKi…2p2yD5FG`](https://explorer.solana.com/tx/2WjzdGKiAfCsD3e6NXsCWjrrzXjERc45vm5gkvXNEhPgVbkYrvgndNEzMsC2nhTHfAxruysbSZQupuQg2p2yD5FG?cluster=devnet)
- **Push to a closed app:** app process ended as before; rug [`33m45Lwz…N9qs9aj6`](https://explorer.solana.com/tx/33m45LwzaewUZT2fTeUrvbeTLnrWC4NX2BbKJffD53DcfhxrxjzRxXcoFxAQMK1coBdaRGJiF4Tv87doN9qs9aj6?cluster=devnet); the push arrived 4 seconds later. A tap opened the guarded exit, and 25 seconds later no second copy of the alarm was in the notification list. The exit sold the 291.33 TROLL for 0.09964 dSOL. [`594teYuP…WZCdoEBV`](https://explorer.solana.com/tx/594teYuPs4KNeXH2z3TECqbGVPCDdpxAk8xuF3n3iBC1Rg4qwVXk5sa8ootQwYMsDUGPdLngmtXm39SBWZCdoEBV?cluster=devnet) Pool restored: [`FYc9c7Ka…fhrj4r2s`](https://explorer.solana.com/tx/FYc9c7KaiukqqcvU4jo6BojDGpUr5MYvs4GR4hzVZHC5oaSHMj7NzD6ss77CfFoy4ico9K7Z1Ej2A6jfhrj4r2s?cluster=devnet).
- Settings shows "Guarded v1.3.0"; no error in the system log.

The signed file is the one in the [1.3.0 release](https://github.com/sirius-labs-dev/guarded/releases/tag/v1.3.0) (SHA-256 `9778c5460ec901c79b140eba6d5690eb230dd8e61564d97f80ed6e79fe37fc23`).

## What was not covered

- A real QR code was not scanned (the emulator's camera shows a test scene). The scanner screen, its permission explanation and the system dialog were checked.
- Sections 1 to 6 and 8 used the debug build through the Expo development client (its floating developer button is switched off for the pictures). Sections 7, 9, 10 and 11 used release APKs.
- Section 9 ran the redesigned interface as a release build, on an arm64 emulator.
- The first 1.2.0 run in section 10 did not repeat the rug alarm and the guarded exit, and Fake Wallet reused the authorisation it already had there. The second 1.2.0 run, on 15 December, covered both, with a new wallet account.
- The identity check was looked at on 14 December 2026, with 1.2.0 on the clean emulator: disconnect in the Wallet tab, then connect again. Fake Wallet showed the icon, the name and the https address, but "Verification failed". Its verifier (`solana-mobile/digital-asset-links-android`) accepts `assetlinks.json` only when the type is exactly `application/json`, and Vercel serves static `.json` files as `application/json; charset=utf-8`. The site now sends the file from a small function with the exact type (`site/api/assetlinks.js`, routed by `site/vercel.json`); after that change Fake Wallet showed "Verification successful" and the connect went through. Nothing in the app changed.
- The short vibration that goes with a verdict cannot be felt on an emulator.
- Push notifications were tested on an emulator with Google Play services. A device without them gets no push token; the app then raises alarms itself only while it runs. A force-stopped app (Settings, Force stop) gets no pushes until it is opened again: that is Android's rule.
- The `x86_64` half of the release APK was built but not run: the test computer runs arm64 emulators only.
- For sections 1 to 5 the backend ran on the same computer as the emulator. From section 6 on, every run used the public backend only: section 6 repeats the core of it, and sections 7 to 11 cover the rest, including the faucet, rule changes, the rug alarm and the guarded exit.
- One attempt failed before sending: the emulator lost DNS for a moment right after returning from the wallet. Nothing had been sent. Sending and confirming now retry, because once the wallet has signed, sending the same bytes again is harmless.

## Do it again

```bash
cd app && npx expo start --dev-client
```

Open the app, pick a prepared token, buy, sign in the wallet. The app uses the public backend; to run your own, see "Run it" in the [README](../README.md). To stage a rug for a token the wallet holds (operator key needed): `npm run judge:rug -- --scenario healthy --percent 60`, then `npm run judge:rug -- --scenario healthy --restore`.
