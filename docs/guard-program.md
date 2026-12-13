# Guard program (13 Dec 2026)

**Status: built and tested on a local validator. 33 of 33 tests pass. Not deployed to devnet or mainnet.**

- Source: `programs/guard` (Anchor 0.32.1). Tests: `tests/guard.test.ts`.
- Program id: `A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ`. Its keypair is in `target/deploy/guard-keypair.json`, which is not in git. Back it up before a deploy: the same file is needed to deploy to this address.

## What it does
One transaction, signed once in the wallet:

```text
[setup: create token accounts, wrap SOL]  Ed25519 verify  guard_begin  <swap>  guard_end  [cleanup]
```

- `guard_begin` checks the user's rules against live chain state and a signed CoinGecko snapshot, then records the user's balances.
- `guard_end` works out the price the swap really executed at and compares it with the snapshot's price.
- If any check fails, the whole transaction reverts and no funds move. Each reason has its own error code.

`guard_begin` and `guard_end` sit directly around the swap, after the setup instructions and before the cleanup. That way the balance change is the swap alone, not account rent or SOL wrapping.

## Rules account
One per user, at PDA `["rules", user]`, 218 bytes. Instructions: `init_rules`, `update_rules` (owner only).

| Field | Meaning |
|---|---|
| `attestor` | Ed25519 key whose snapshots this user accepts |
| `quote_mint` | Mint the user pays with (wrapped SOL in the app) |
| `min_liquidity` | Minimum quote-side pool reserve, in the quote mint's smallest unit |
| `min_pool_age_secs` | Minimum pool age |
| `max_top10_bps` | Maximum share of the top 10 holders, basis points |
| `max_price_deviation_bps` | Maximum gap between executed and attested price, basis points |
| `pending` | Balances and price saved by `guard_begin` for `guard_end`. Never outlives a transaction. |

## Attestation: 80 bytes, little-endian
Signed by the attestor and verified by Solana's native Ed25519 program in the instruction directly before `guard_begin`.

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
| 6010 | `MissingEd25519Instruction` | The instruction directly before `guard_begin` |
| 6011 | `MalformedEd25519Instruction` | One signature only; signature, key and message all inside that instruction |
| 6012 | `BadAttestationFormat` | Message must be 80 bytes with a non-zero price |
| 6013 | `BadAttestationSigner` | Signer must equal `rules.attestor` |
| 6014 | `AttestationMintMismatch` | Attested mint must equal the mint account |
| 6015 | `AttestationExpired` | Current slot must not be past the expiry slot |
| 6016 | `HolderConcentrationTooHigh` | Attested top-10 share against the rule |
| 6017 | `PoolTooYoung` | Attested pool creation time against the on-chain clock |
| 6018 | `PriceGapTooWide` | Executed price (from balance changes) against the attested price, in either direction |
| 6019, 6020 | `NothingSpent`, `NothingReceived` | Balance changes |
| 6021 | `MissingGuardEnd` | `guard_begin` refuses to run unless `guard_end` for the same rules account follows in the transaction |
| 6022 | `GuardNotActive` | `guard_end` without `guard_begin` |
| 6023–6025 | `GuardAlreadyActive`, `CpiNotAllowed`, `AccountMismatch` | Call shape |
| 6026–6029 | `InvalidMint`, `InvalidTokenAccount`, `InvalidRules`, `MathOverflow` | Inputs |

## Test results (local validator)
`npm run program:test` → **33 passing**.

| Group | Tests |
|---|---|
| Rules account | create; cannot create twice; owner updates every limit; update by another signer refused; out-of-range limits refused |
| Pass | healthy token at the attested price; price 3.1% off with a 5% limit; Token-2022 mint |
| Token safety | `MintAuthorityActive`, `FreezeAuthorityActive`, three Token-2022 extensions |
| Liquidity | liquidity pulled after the attestation was signed → `LiquidityTooLow`; vaults from two pools; the user's own accounts as vaults |
| Attestation | see the attack table below; plus top-10 share too high and pool too young |
| Execution | price 25% above and 23% below the attested price; payment taken with no tokens returned |
| Call shape | see the attack table below; plus `guard_end` given a different account |

**Attack tests**

| Attack | Result |
|---|---|
| Forged attestation signed by another key | Rejected: `BadAttestationSigner` |
| Corrupted signature | Rejected by the Ed25519 program before the guard runs |
| Decoy Ed25519 instruction: shows the real attestor's key, but its offsets point the signature check at another instruction | Rejected: `MalformedEd25519Instruction` |
| Expired attestation | Rejected: `AttestationExpired` |
| Attestation for a different mint | Rejected: `AttestationMintMismatch` |
| `guard_begin` with no Ed25519 instruction, or with another instruction in between | Rejected: `MissingEd25519Instruction` |
| `guard_begin` without `guard_end` | Rejected: `MissingGuardEnd` |
| `guard_end` without `guard_begin` | Rejected: `GuardNotActive` |

Three of the reject tests also assert that no balance changed, and the last test confirms no guard state is left behind.

## Compute units
Measured from the transaction logs of the passing buys (size-optimised build):

| Instruction | SPL Token | Token-2022 |
|---|---|---|
| `guard_begin` | 15,175 | 15,277 |
| `guard_end` | 5,353 | 5,387 |
| **Total** | **20,528** | **20,664** |

The limit is 1,400,000 per transaction. The earlier speed-optimised build used 9,981 + 3,152, but it was 46% larger.

## Size and deploy cost
| Build | Size | Program rent |
|---|---|---|
| Speed-optimised, with on-chain IDL instructions | 264,488 bytes | 0.6815 SOL |
| **Size-optimised (`opt-level = "z"`), `no-idl` (current)** | **180,992 bytes** | **0.4665 SOL** |

Devnet deploy of the current build, at the rent rate devnet reports today:

| Item | SOL |
|---|---|
| Program data account rent (locked while the program exists; returned if it is closed) | 0.4665 |
| Program account rent | 0.0004 |
| Upload fees, about 180 write transactions | 0.0009 |
| **Total** | **about 0.47** |

- Mainnet reports the same rent rate, so about 0.47 SOL there too, plus priority fees.
- Keep some margin (0.6 SOL in the wallet): an interrupted upload leaves its rent in a buffer account until it is resumed or closed.
- The program is deployed with no spare room, so a larger upgrade needs `solana program extend` and a little more rent.
- Each user's rules account costs 0.00089 SOL of rent.

## Known limits
- **Vault accounts are supplied by the client.** The program checks that they are token accounts for the right mints, share one authority and are not the user's, but not that they are the pool the swap uses. Proposed hardening: require both vaults to appear in an instruction between `guard_begin` and `guard_end`.
- **Liquidity is measured in the user's quote mint**, so the pool must be quoted in it. In practice: guarded buys use direct SOL-quoted pools (`onlyDirectRoutes`), not multi-hop routes.
- **Buys only.** A guarded exit (sell) needs its own rule set: no token-safety checks, price check only.
- **The swap in the tests is a stand-in** (two token transfers). The guard never inspects the swap, only vault state before it and balance changes after it. A run with a real Jupiter swap is still to do.

## Build and test
The Solana toolchain's default compiler is too old for current dependencies, so the build selects a newer one:

```bash
npm install
npm run program:test
```

`program:test` creates a throwaway local wallet in `.localnet/`, builds the program with `--tools-version v1.52`, generates the IDL, starts a local validator and runs the tests.
