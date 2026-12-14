# Guard program (13 Dec 2026)

**Status: both programs are live on devnet (deployed 13 Dec 2026). Not on mainnet.**

- 55 of 55 tests pass on a local validator (`npm run program:test`).
- Guarded buys and exits also run with **real Jupiter swaps** on copied mainnet pool state (`npm run fork:test`).
- An end-to-end smoke test passes on devnet (`npm run devnet:smoke`); see "Devnet deployment".

| Program | Source | Deployed size (SBPF v3) | Program id on devnet |
|---|---|---|---|
| Guard (Anchor 0.32) | `programs/guard` | 159,664 bytes | [`A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ`](https://explorer.solana.com/address/A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ?cluster=devnet) |
| Demo swap leg, devnet only (plain Rust) | `programs/demo-swap` | 38,688 bytes | [`4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs`](https://explorer.solana.com/address/4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs?cluster=devnet) |

The program keypairs are in `target/deploy/*-keypair.json`, which is not in git. Keep a backup: the same files are needed to deploy to these addresses on another cluster.

## What it does
One transaction, signed once in the wallet:

```text
[setup]  Ed25519 verify  guard_begin  <swap>  guard_end  [cleanup]     buy
[setup]  Ed25519 verify  exit_begin   <swap>  exit_end   [cleanup]     sell
```

- **`guard_begin`** checks the user's rules against live chain state and a signed CoinGecko snapshot, then records balances.
- **`guard_end`** works out the price the swap really executed at and compares it with the snapshot's price. It also checks that the swap went through the pool whose liquidity was checked.
- **`exit_begin` / `exit_end`** guard a sell. No token-safety or liquidity rule applies, because a user must always be able to leave. Only the executed price is checked, and only against being too low.
- If any check fails, the whole transaction reverts and no funds move. Each reason has its own error code.

The begin and end instructions sit directly around the swap, after the setup instructions (create token accounts, wrap SOL) and before the cleanup. That way the balance change is the swap alone.

## Rules account
One per user, at PDA `["rules", user]`, 300 bytes. Instructions: `init_rules`, `update_rules` (owner only).

| Field | Meaning |
|---|---|
| `attestor` | Ed25519 key whose snapshots this user accepts |
| `quote_mint` | Mint the user pays with (wrapped SOL in the app) |
| `min_liquidity` | Minimum quote-side pool reserve, in the quote mint's smallest unit |
| `min_pool_age_secs` | Minimum pool age |
| `max_top10_bps` | Maximum share of the top 10 holders, basis points |
| `max_price_deviation_bps` | Buy: maximum gap between executed and attested price, either way |
| `max_exit_slippage_bps` | Sell: how far below the attested price the sell may execute |
| `pending` | Balances and price saved by a begin instruction for its end. Never outlives a transaction. |

## Attestation: 80 bytes, little-endian
Signed by the attestor and verified by Solana's native Ed25519 program in the instruction directly before the begin instruction. Encoder: `backend/src/attestation.ts`, the one the backend attestor signs with (`lib/attestation.ts` wraps it for the tests and scripts). The attestor itself is described in `backend/README.md`.

| Bytes | Field |
|---|---|
| 0..32 | Token mint |
| 32..40 | Expiry slot (u64) |
| 40..48 | Price numerator (u64): this many quote units ... |
| 48..56 | Price denominator (u64): ... buy this many token units |
| 56..58 | Top-10 holder share, basis points (u16). Unknown must be sent as 10000. |
| 58..62 | Pool creation time, unix seconds (u32). 0 means unknown. |
| 62 | Sell share of recent trades, percent (u8, informational) |
| 63 | GeckoTerminal score (u8, informational) |
| 64..80 | First 16 bytes of sha256(raw CoinGecko JSON), for off-chain audit |

## Checks and error codes
| Code | Error | Checked against |
|---|---|---|
| 6000 | `MintAuthorityActive` | Mint account, live |
| 6001 | `FreezeAuthorityActive` | Mint account, live |
| 6002–6007 | `PermanentDelegateExtension`, `TransferHookExtension`, `TransferFeeExtension`, `NonTransferableExtension`, `PausableExtension`, `DefaultFrozenExtension` | Token-2022 extensions in the mint account, live |
| 6008 | `LiquidityTooLow` | Pool quote vault balance, live |
| 6009 | `InvalidPoolVault` | Vaults must be token accounts for the token and the quote mint, share one authority, and not belong to the user |
| 6010 | `MissingEd25519Instruction` | The instruction directly before the begin instruction |
| 6011 | `MalformedEd25519Instruction` | One signature only; signature, key and message all inside that instruction |
| 6012 | `BadAttestationFormat` | Message must be 80 bytes with a non-zero price |
| 6013 | `BadAttestationSigner` | Signer must equal `rules.attestor` |
| 6014 | `AttestationMintMismatch` | Attested mint must equal the token being traded |
| 6015 | `AttestationExpired` | Current slot must not be past the expiry slot |
| 6016 | `HolderConcentrationTooHigh` | Attested top-10 share against the rule |
| 6017 | `PoolTooYoung` | Attested pool creation time against the on-chain clock. An unknown creation time (0) fails whenever an age rule is set. |
| 6018 | `PriceGapTooWide` | Buy: executed price (from balance changes) against the attested price, in either direction |
| 6019, 6020 | `NothingSpent`, `NothingReceived` | Balance changes |
| 6021 | `MissingGuardEnd` | A begin instruction refuses to run unless its matching end follows in the transaction |
| 6022 | `GuardNotActive` | An end instruction without its begin |
| 6023–6025 | `GuardAlreadyActive`, `CpiNotAllowed`, `AccountMismatch` | Call shape |
| 6026–6029 | `InvalidMint`, `InvalidTokenAccount`, `InvalidRules`, `MathOverflow` | Inputs |
| 6030 | `SwapBypassedPool` | The checked base vault must have paid out at least what the user received, and at least half of what the user paid must have arrived in the checked quote vault |
| 6031 | `ExitPriceTooLow` | Sell: proceeds against the attested price minus the exit tolerance |

## Test results on a local validator
`npm run program:test` → **55 passing**.

| Group | Tests |
|---|---|
| Rules account (5) | create; cannot create twice; owner updates every limit; update by another signer refused; out-of-range limits refused |
| Buy passes (3) | healthy token at the attested price; price 3.1% off with a 5% limit; Token-2022 mint |
| Token safety (5) | `MintAuthorityActive`, `FreezeAuthorityActive`, three Token-2022 extensions |
| Liquidity and pool (5) | liquidity pulled after the snapshot was signed; vaults from two pools; the user's own accounts as vaults; **liquidity checked on a deep pool while the swap uses a shallow one**; the same with dust sent through the checked vaults |
| Attestation (11) | see the attack table; plus bad format, top-10 share too high, pool too young, pool age unknown |
| Execution and call shape (7) | price 25% above and 23% below; payment taken with no tokens returned; see the attack table |
| Guarded exit (12) | sell at the attested price; 10% below with a 15% limit; better than attested; 40% below → `ExitPriceTooLow`; **exit from a token that fails the buy rules still works**; forged, expired, wrong-mint and missing attestation; mismatched begin/end pairs |
| Demo swap leg (7) | guarded buy and exit through it; bad fill → `PriceGapTooWide` / `ExitPriceTooLow`; creator pulls liquidity → `LiquidityTooLow`; only the creator can withdraw; foreign vaults refused |

**Attack tests**

| Attack | Result |
|---|---|
| Forged attestation signed by another key | `BadAttestationSigner` |
| Corrupted signature | Rejected by the Ed25519 program before the guard runs |
| Decoy Ed25519 instruction: shows the real attestor's key, but its offsets point the signature check at another instruction | `MalformedEd25519Instruction` |
| Expired attestation | `AttestationExpired` |
| Attestation for a different mint | `AttestationMintMismatch` |
| Begin with no Ed25519 instruction, or with another instruction in between | `MissingEd25519Instruction` |
| `guard_begin` without `guard_end`; `exit_begin` closed with `guard_end` | `MissingGuardEnd` |
| An end instruction on its own | `GuardNotActive` |
| Liquidity shown from one pool, swap done in another | `SwapBypassedPool` |

Several reject tests also assert that no balance changed.

## Real Jupiter swaps on copied mainnet state
`npm run fork:test` (`scripts/jupiter-fork.ts`). Nothing is sent to mainnet; it is only read.

1. Ask Jupiter for a single-pool route (`onlyDirectRoutes`, `maxAccounts=24`) for a trending long-tail token.
2. Copy the route's pool accounts, programs and Jupiter's own lookup tables into an in-process Solana VM (LiteSVM), and load the guard next to them.
3. Sign an attestation carrying **the pool's real CoinGecko price** and run the guarded transaction with Jupiter's real swap instruction.

A local `solana-test-validator` cannot do this: Jupiter's mainnet program is built as SBPF v3, which Agave 2.2 and 3.1 refuse to load.

Results on 13 Dec 2026 (0.01 SOL buys, 5% price tolerance):

| DEX (Jupiter label) | Buy | Expired snapshot | Attested price 25% off | Rule above the pool's reserve | Exit | Buy size | Buy compute |
|---|---|---|---|---|---|---|---|
| Meteora DLMM | pass | `AttestationExpired` | `PriceGapTooWide` | `LiquidityTooLow` | pass | 927–1021 bytes | 104k–111k |
| Meteora DLMM Pro | pass | same | same | same | pass | 925–927 bytes | 102k–107k |
| Orca Whirlpool | pass | same | same | same | pass | 1012 bytes | 106k–112k |
| Pump.fun AMM | pass | same | same | same | pass | 953 bytes | 118k–135k |
| Raydium CPMM | pass in 4 of 5 runs | same | same | same | pass | 912 bytes | 83k–88k |
| Raydium AMM (a token with a live mint authority) | `MintAuthorityActive` | | | | | 874 bytes | 48k–49k |
| USDC (live mint authority) | `MintAuthorityActive` | | | | | up to 1081 bytes | 49k |

- **Size:** every transaction fits in the 1232-byte limit, with Jupiter's real lookup tables. The largest was 1081 bytes.
- **Compute:** the guard's share is 17k–18k (`guard_begin`) plus 7.2k–7.3k (`guard_end`); an exit costs 15k–16k plus 6.1k. Exit transactions were 875–984 bytes.
- **Pool binding holds on real pools:** the checked base vault paid out 100% of what the user received; 99.98–100% of the payment arrived in the checked quote vault (Pump.fun sends a small fee elsewhere).
- **Finding: CoinGecko's price and real execution drift apart on fast-moving tokens.** Executed price against CoinGecko's pool price was between −8 and +382 basis points in passing buys. For one actively traded token, Jupiter's quote was −120 to +478 basis points away from CoinGecko across three runs a minute apart, and one buy was correctly rejected with `PriceGapTooWide` at the 5% tolerance. What to do about it is listed under "Known limits".
- One route went through a market-maker pool (Scorch). Its swap fails when replayed from copied accounts, before `guard_end` runs, so it says nothing about the guard. `guard_begin` passed on it.

## Demo swap leg (devnet only)
Jupiter and the pools it uses do not exist on devnet. `programs/demo-swap` stands in for them between the guard instructions. **It is not a DEX and holds nothing of value.** Every fill logs `DEMO SWAP (devnet stand-in for a DEX, no real value)`.

- A pool is a program address derived from its creator and the token mint. Its vaults are the pool's associated token accounts. There is no other state.
- `swap` fills at the price the caller states, in either direction. The intent is that the app passes Jupiter's live mainnet quote for the real token, so the guard's price check on devnet compares a real quote with a real CoinGecko price.
- `withdraw` lets the pool creator remove liquidity, to demo a rug: the next guarded buy fails with `LiquidityTooLow`.
- The guard around it is the same program as on mainnet and treats the demo leg exactly like a real swap.
- Because the stated price is free, anyone can trade a demo pool out of balance. Whoever runs the demo refills it; the tokens are worthless.

## Devnet deployment (13 Dec 2026)
| | Guard | Demo swap leg |
|---|---|---|
| Program id | `A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ` | `4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs` |
| Size (SBPF v3) | 159,664 bytes | 38,688 bytes |
| Cost (rent, locked while deployed, plus fees) | 0.4128 SOL | 0.1007 SOL |
| Deploy transaction | [open](https://explorer.solana.com/tx/3u8PqhjGmbQC6xoYbKfCDuNj4feRNgw59nJECK9jQrwVBQTMT7EDygcV2FBJ75LkGiegbVVkAX6cXVgbcf6ioD7b?cluster=devnet) | [open](https://explorer.solana.com/tx/3copbJdV4GzgL8v9FMnLkXJrjRmthWxr3BkZCtJqGwnjKC9T5B4z6q9q3Sg96STqCDg8uuQVV82Sa55ErL7h8Hh?cluster=devnet) |

- **Devnet only accepts SBPF v3 programs** (SIMD-0500 is active there). A default build is SBPF v0 and is rejected at the last deploy step with `Detected sbpf_version required by the executable which are not enabled`. `npm run program:build:v3` builds both programs with `--arch v3` into `target/deploy-v3/`.
- **Solana CLIs older than 4.x cannot deploy a v3 file**: their local pre-check fails with `invalid file header`. `scripts/deploy-program.ts` sends the same loader instructions itself (create a buffer, write the program, deploy from the buffer) and leaves the verification to the cluster. It refuses any cluster other than devnet, can resume an interrupted upload, and does first deploys only (no upgrades yet).
- **The bytes on chain are identical to the local v3 build** (compared after the deploy with `solana program dump`), and a rebuild reproduces them.
- **What tested the v3 build.** The local test validator used here (Agave 2.2) cannot run SBPF v3, so the 55 localnet tests run on the v0 build of the same source. The v3 build is covered by the real-Jupiter test (`GUARD_SO=target/deploy-v3/guard.so npm run fork:test`: 21 of 21 steps on Meteora DLMM, Orca Whirlpool and Pump.fun AMM) and by the smoke test below.
- The upgrade authority is the deployer's devnet wallet.

**Smoke test on devnet** (`npm run devnet:smoke -- --funder <keypair>`). The rejected transactions were sent without the RPC's pre-check, so they are on chain too.

| Step | Result | Transaction |
|---|---|---|
| 1. Create the user's rules account | ok | [open](https://explorer.solana.com/tx/4NS6sbsKpUJR2hNW4gj6zrRSZPoCzQKteEmTN93MWUyehokAbnEK3rPKyUJwDMqC43LD68TkvDuki5NVaVnvu7KA?cluster=devnet) |
| 2. Guarded buy with a valid attestation: Ed25519 verify, `guard_begin`, demo swap, `guard_end` | **pass**: 0.002 SOL spent, 2,000 demo tokens received, 36,284 compute units | [open](https://explorer.solana.com/tx/62RwdmiUTgewK6Rw2DUeNrcZnkoeV16HgJ9j5QMSX4nFrT9Jbx9J9S1DwyWEUvGy5eUryzgJ5dCnt3KStjp7W4dq?cluster=devnet) |
| 3. The same buy, attestation signed by a key the rules do not name | **rejected**: `BadAttestationSigner` (6013), no funds moved | [open](https://explorer.solana.com/tx/57rPR6Y76vVJhy2zByi1QarBcYDK32ajyAQoXUXb6q56YAwzAgUcykV9WTqn3WqgKpZkocSdkREZw34jv5VEJfhe?cluster=devnet) |
| 4. Guarded exit: Ed25519 verify, `exit_begin`, demo swap, `exit_end` | **pass**: 1,000 tokens sold for 0.001 SOL | [open](https://explorer.solana.com/tx/4eWRTrvcfQzTp8pMYw55fzJ7bMFXVKv3axYqUsgiRjD5MkfGM2tzmaN49fUH39tUtj5bFc9N6KrXXHWoxVJ2CsvJ?cluster=devnet) |
| 5. The pool creator withdraws liquidity, then a guarded buy | **rejected**: `LiquidityTooLow` (6008) | [open](https://explorer.solana.com/tx/37YbUCbKyr2XwLwfqHdKENz7SYcrxDCp9AiaEJEQHbJoWzgm2rXoPXMAqpbBqrjEPH5HkWsNsTmooEeoTmiB6XSc?cluster=devnet) |

The whole run cost 0.004 SOL: the test accounts are topped up by the funder and hand back what is left.

## Compute units (local tests)
| Instruction | SPL Token | Token-2022 |
|---|---|---|
| `guard_begin` | 16,308 | 16,410 |
| `guard_end` | 7,184 | 7,252 |
| `exit_begin` | 14,290 | |
| `exit_end` | 6,108 | |
| Demo swap | about 27,000 | |

The limit is 1,400,000 per transaction. A whole guarded buy through the demo leg uses about 50,000 in the local tests (SBPF v0 build) and 36,284 on devnet (SBPF v3 build).

## Size and deploy cost
Actual cost of the devnet deploy on 13 Dec 2026. Mainnet reported the same rent rate.

| Program | SBPF v3 (deployed) | SBPF v0 (local tests) | Cost on devnet |
|---|---|---|---|
| Guard | 159,664 bytes | 193,400 bytes | 0.4128 SOL |
| Demo swap (devnet only) | 38,688 bytes | 45,600 bytes | 0.1007 SOL |
| **Both** | | | **0.5135 SOL** |

- Rent stays locked while a program exists and is returned if it is closed.
- An upgrade uploads the new version to a temporary account first, so it needs the program's rent again for a moment (returned when the upgrade lands).
- Programs are deployed with no spare room; a larger upgrade needs the program extended first.
- Per user: 0.0011 SOL for the rules account. Per demo pool: about 0.002 SOL for a mint and two vaults.
- The guard is built for size (`opt-level = "z"`, no on-chain IDL instructions).

## Known limits
- **Price drift.** The attested price is CoinGecko's; the executed price is the pool's. On fast-moving tokens they can differ by several percent within a minute (measured above), so a tight tolerance rejects honest trades. It is handled outside the program: the attestor reads the pool's price at most 5 seconds old and signs it with an expiry of 150 slots (about a minute); the buy and sell screen refreshes Jupiter's quote every 15 seconds and warns when it is past the limit from CoinGecko's price; when the user taps buy, the app fetches a new snapshot and quote and, if the gap has moved past the limit since the screen was drawn, says so before the wallet opens. The default limit is 5% (presets 1, 3, 5 and 10% in the Rules tab). A trade past the limit can still be sent on purpose, and the chain then refuses it.
- **What "the pool" means.** The guard proves that the two vaults it measured are the ones the trade went through. It cannot tell an AMM pool from any other counterparty that holds the same reserves in two token accounts under one authority.
- **Pools must hold both sides in token accounts.** That covers Raydium, Orca, Meteora and Pump.fun's AMM. A pump.fun bonding curve keeps its SOL as plain lamports, so a token still on the curve fails closed with `InvalidPoolVault`.
- **Single-pool, SOL-quoted routes only.** Liquidity is measured in the user's quote mint, and the pool binding expects one pool. Multi-hop and split routes fail closed.
- **A guarded exit checks the price only**, by design.
- **Market-maker pools** (for example Scorch) could not be replayed offline and are untested end to end.

## Build and test
The Solana toolchain's default compiler is too old for current dependencies, so the build selects a newer one (`--tools-version v1.52`).

```bash
npm install
```

```bash
npm run program:test
```

```bash
npm run fork:test
```

- `program:test` creates a throwaway local wallet in `.localnet/`, builds both programs, generates the guard's IDL, starts a local validator and runs the tests.
- `fork:test` needs internet access and a CoinGecko API key in `~/coingecko-key.txt` (or `COINGECKO_KEY_FILE`). `MINTS=<mint,mint>` picks the tokens; by default it takes CoinGecko's trending Solana pools. `GUARD_SO=<file>` picks the guard build to test.

**Building for devnet (SBPF v3)** needs a `cargo-build-sbf` that knows `--arch v3` (3.1 or newer) and platform-tools v1.56 or newer; the binaries on devnet were built with cargo-build-sbf 3.1.13 and platform-tools v1.58. `CARGO_BUILD_SBF` points the script at a specific binary.

```bash
npm run program:build:v3
```

```bash
npm run devnet:deploy -- --program target/deploy-v3/guard.so --program-keypair target/deploy/guard-keypair.json --payer <keypair> --buffer-keypair .keys/guard-buffer-keypair.json
```

```bash
npm run devnet:smoke -- --funder <keypair>
```

- If a deploy stops half way, run the same command again: it continues with the same buffer. To give up instead and get the SOL back, close the buffer with `solana program close <buffer address>`.
- `devnet:smoke` keeps its throwaway test keys in `.keys/devnet-smoke/` (not in git).
