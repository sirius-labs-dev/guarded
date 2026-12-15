# Guarded: privacy policy

Last updated: 15 December 2026. Publisher: Sirius Labs.

Guarded is an open-source Android app. It has no accounts, no ads and no analytics or
tracking code. This page says what leaves your phone, where it goes and what is kept.
The source is public, so every statement here can be checked:
<https://github.com/sirius-labs-dev/guarded>.

## What Guarded never has

- **Your keys.** Guarded connects to your wallet app through Mobile Wallet Adapter. Your
  wallet shows you each request and signs it; Guarded only ever sees your public address
  and the signed result.
- **Your name, email, phone number or contacts.** It does not ask for them.
- **Your location, photos or files.** The camera is used only to read a QR code, on the
  phone; no picture is stored or sent.

## What leaves your phone

| What | Goes to | Why |
| --- | --- | --- |
| The token address you check, and the amount you ask a quote for | Guarded's backend, which asks CoinGecko and Jupiter on your behalf | To build the risk report, the price snapshot and the quote. Your wallet address is not part of these requests. |
| A random id made on your phone, and the token addresses you want watched | Guarded's backend | So the rug alarm knows which pools to watch and which alarms are yours. The id is not linked to your wallet. |
| This installation's Expo push token, once you allow notifications | Guarded's backend, which hands it to Expo's push service; Expo delivers through Google's Firebase Cloud Messaging | So a rug alarm reaches you while Guarded is closed. The token is not linked to your wallet. |
| Your wallet's public address, when you tap "Get test funds" | Guarded's backend | To send devnet test funds to that address. The transfer is a public devnet transaction. |
| Your wallet's public address and the transactions you sign | Solana's public RPC nodes (devnet for trades; mainnet, read-only, for the Seeker Genesis Token and .skr name) | To read balances and your rules account, to send what you signed, and to see whether the wallet holds a Seeker Genesis Token. Everything on a blockchain is public and permanent. |
| A request for a token's picture | The address CoinGecko gives for that picture | To show the token's logo. |

Like any server, the backend and these services see the IP address a request comes from.

A link you tap in the app (a transaction on Solana Explorer, or "Powered by CoinGecko API") opens in
your browser, under that site's own policy. A transaction link carries the transaction's id.

## What is kept

- **On your phone:** your settings, the list of watched tokens, past alarms and the random
  id. Removing the app removes them. If Android backup is on for your Google account,
  Android may include them in that backup, which Guarded neither reads nor controls.
- **On Guarded's backend:** the watch list, recent alarms and the push token stored under your random id,
  in a file on the server's temporary disk, until you stop watching or until the server
  restarts or is redeployed (that disk is then emptied; there is no database). Request
  times per IP address are held in memory only, to limit abuse: a limit counts at most the
  last day, and the times are gone when the server restarts. Guarded never writes them to
  disk. The hosting provider keeps its own short-lived access logs.
- **On Solana:** your rules account and your transactions, like every on-chain record.

Nothing is sold, shared for advertising or used to build a profile of you.

## Notifications

When you allow notifications, the app asks Expo for a push token for this installation and
sends it to Guarded's backend with your watch list. The backend sends each alarm to Expo's push
service with that token, and Expo delivers it through Google's Firebase Cloud Messaging; the
alarm's title and text pass through those services. While Guarded is open it raises alarms
itself. Turning notifications off in Android's settings stops them; removing the app makes the
token useless. No analytics are collected through Firebase.

## Children

Guarded is not directed at children under 13 (or the minimum age in your country).

## Changes and contact

Changes to this policy are made in this file; its history is public. Questions and
requests: open an issue at <https://github.com/sirius-labs-dev/guarded/issues>.
