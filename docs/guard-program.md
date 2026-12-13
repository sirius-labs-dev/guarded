# Guard program (13 Dec 2026)

**Status: built and tested locally. Not deployed to devnet or mainnet.**

- 54 of 54 tests pass on a local validator (`npm run program:test`).
- Guarded buys and exits also run with **real Jupiter swaps** on copied mainnet pool state (`npm run fork:test`).

| Program | Source | Size | Program id |
|---|---|---|---|
| Guard (Anchor 0.32.1) | `programs/guard` | 193,384 bytes | `A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ` |
| Demo swap leg, devnet only (plain Rust) | `programs/demo-swap` | 45,600 bytes | `4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs` |

The program keypairs are in `target/deploy/*-keypair.json`, which is not in git. Back them up before a deploy: the same files are needed to deploy to these addresses.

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
Signed by the attestor and verified by Solana's native Ed25519 program in the instruction directly before the begin instruction. Encoder: `lib/attestation.ts`.

| Bytes | Field |
|---|---|
| 0..32 | Token mint |
| 32..40 | Expiry slot (u64) |
| 40..48 | Price numerator (u64): this many quote units ... |
| 48..56 | Price denominator (u64): ... buy this many token units |
| 56..58 | Top-10 holder share, basis points (u16) |
| 58..62 | Pool creation time, unix seconds (u32) |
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
| 6017 | `PoolTooYoung` | Attested pool creation time against the on-chain clock |
| 6018 | `PriceGapTooWide` | Buy: executed price (from balance changes) against the attested price, in either direction |
| 6019, 6020 | `NothingSpent`, `NothingReceived` | Balance changes |
| 6021 | `MissingGuardEnd` | A begin instruction refuses to run unless its matching end follows in the transaction |
| 6022 | `GuardNotActive` | An end instruction without its begin |
| 6023–6025 | `GuardAlreadyActive`, `CpiNotAllowed`, `AccountMismatch` | Call shape |
| 6026–6029 | `InvalidMint`, `InvalidTokenAccount`, `InvalidRules`, `MathOverflow` | Inputs |
| 6030 | `SwapBypassedPool` | The checked base vault must have paid out at least what the user received, and at least half of what the user paid must have arrived in the checked quote vault |
| 6031 | `ExitPriceTooLow` | Sell: proceeds against the attested price minus the exit tolerance |

## Test results on a local validator
`npm run program:test` → **54 passing**.

| Group | Tests |
|---|---|
| Rules account (5) | create; cannot create twice; owner updates every limit; update by another signer refused; out-of-range limits refused |
| Buy passes (3) | healthy token at the attested price; price 3.1% off with a 5% limit; Token-2022 mint |
| Token safety (5) | `MintAuthorityActive`, `FreezeAuthorityActive`, three Token-2022 extensions |
| Liquidity and pool (5) | liquidity pulled after the snapshot was signed; vaults from two pools; the user's own accounts as vaults; **liquidity checked on a deep pool while the swap uses a shallow one**; the same with dust sent through the checked vaults |
| Attestation (10) | see the attack table; plus bad format, top-10 share too high, pool too young |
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

## Compute units (local tests)
| Instruction | SPL Token | Token-2022 |
|---|---|---|
| `guard_begin` | 16,308 | 16,410 |
| `guard_end` | 7,184 | 7,252 |
| `exit_begin` | 14,290 | |
| `exit_end` | 6,108 | |
| Demo swap | about 27,000 | |

The limit is 1,400,000 per transaction. A whole guarded buy through the demo leg uses about 50,000.

## Size and deploy cost
Rent at the rate devnet reports today; mainnet reported the same rate.

| Program | Size | Rent | Total with fees |
|---|---|---|---|
| Guard | 193,384 bytes | 0.4984 SOL | about 0.50 SOL |
| Demo swap (devnet only) | 45,600 bytes | 0.1179 SOL | about 0.12 SOL |
| **Both, devnet** | | | **about 0.62 SOL** |

- Rent stays locked while a program exists and is returned if it is closed.
- An upgrade uploads the new version to a temporary account first, so it needs the program's rent again for a moment (returned when the upgrade lands). Deploy once, in final form.
- Programs are deployed with no spare room; a larger upgrade needs `solana program extend`.
- Per user: 0.0011 SOL for the rules account. Per demo pool: about 0.002 SOL for a mint and two vaults.
- The guard is built for size (`opt-level = "z"`, no on-chain IDL instructions).

## Known limits
- **Price drift.** The attested price is CoinGecko's; the executed price is the pool's. On fast-moving tokens they can differ by several percent within a minute (measured above), so a tight tolerance rejects honest trades. Planned handling, all outside the program: the attestor signs the freshest price it can get with a short expiry; the app compares Jupiter's quote with the attested price before asking for a signature and offers a refresh; the default tolerance is chosen with these numbers in mind.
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
- `fork:test` needs internet access and a CoinGecko API key in `~/coingecko-key.txt` (or `COINGECKO_KEY_FILE`). `MINTS=<mint,mint>` picks the tokens; by default it takes CoinGecko's trending Solana pools.
