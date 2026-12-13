# Guarded on the Solana dApp Store: what is prepared

**Nothing here is published.** This folder holds what the Solana Mobile Publisher Portal
(<https://publish.solanamobile.com>) asks for, so that creating the listing is copy and
paste. Rules as read in Solana Mobile's docs on 13 Dec 2026:
[submit a new app](https://docs.solanamobile.com/dapp-store/submit-new-app),
[listing page guidelines](https://docs.solanamobile.com/dapp-store/listing-page-guidelines),
[build and sign an APK](https://docs.solanamobile.com/dapp-store/build-and-sign-an-apk),
[publishing CLI](https://docs.solanamobile.com/dapp-store/publishing-cli).

| File | What it is |
|---|---|
| [`listing.json`](listing.json) | Every field of the portal's forms: publisher, app, links, descriptions, what's new, notes for the reviewer. `null` marks a decision that is still open. |
| [`assets/icon-512.png`](assets/icon-512.png) | The icon: 512×512, with a background colour, no transparency. |
| [`assets/banner-1200x600.png`](assets/banner-1200x600.png) | The banner at the top of the listing: 1200×600. |
| [`assets/screenshots/`](assets/screenshots/) | Six previews, all 1080×1920 (portrait 9:16), each under 3 MB. Four to eight are asked for. |
| [`make-assets.py`](make-assets.py) | Draws all of the above and the app's own icons, in the app's colours and fonts, with the screens from `docs/screens`. `python3 dapp-store/make-assets.py` (needs Pillow, and `npm install` in `app/` for the fonts). |
| [`../docs/privacy.md`](../docs/privacy.md), [`../docs/terms.md`](../docs/terms.md) | The privacy policy and the terms of use the listing links to. |

## Check it

```bash
npm run store:check                         # text limits, image sizes, package and version
npm run store:check -- --online             # also opens every link, as the portal does
npm run store:check -- --apk path/to.apk    # also the APK: package, version, arm64-v8a, not a debug build, release key
```

The check uploads nothing and touches no chain. It exists because the official CLI has no
such step: `@solana-mobile/dapp-store-cli` 1.0.1 has no configuration file and no dry run.
Its only job is `dapp-store --apk-file … --keypair … --whats-new …`, which publishes a new
version of an app that already exists in the portal, needs a portal API key, and spends
real SOL (its own pre-flight asks for at least 0.016 SOL on the signer).

## What the store asks of the APK

- A **release** build signed with a release key. Debug builds are rejected.
- It must include `arm64-v8a`, and be at most 2 GB.
- The package name must match the listing exactly and **can never be changed** afterwards.
- Every update needs a higher `versionCode`.
- If the app is ever put on Google Play too, that needs a different signing key.

The signing key is not in this repository and never will be. Whoever holds it can publish
updates; if it is lost, the app can no longer be updated. What is here is its certificate's
SHA-256 fingerprint (`release.signing_certificate_sha256` in `listing.json`), which is public
anyway: every APK the key signs carries it. `npm run store:check -- --apk <file>` fails when
an APK is signed with any other key.

## Publishing, when the time comes

Each of these is done by a person, in the portal, and the on-chain parts cost real SOL on
mainnet. None of it has been done.

1. Sign up at the portal; choose individual or organization; enter name and website.
2. Pass the identity check (KYC for a person, KYB for a company). An app cannot be added before it is approved.
3. Connect a publisher wallet: a new one, used only for this. It is needed for every later release.
4. Add the app: package name, website, support and contact email, terms and privacy links, then the texts and images from this folder. Saving mints the app's NFT.
5. Releases → New Version: upload the signed APK, paste "What's New", submit. Review usually takes three to four business days.

Later versions can be published from a terminal with the CLI instead of step 5.
