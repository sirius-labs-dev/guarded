# Spike: does a guarded buy fit in one transaction? (13 Dec 2026)

**Result: yes.** A guarded buy fits in one v0 transaction for every token measured. With `maxAccounts=24`, the worst case still leaves **202 bytes** of headroom against the 1232-byte limit.

Script: `spikes/tx-size/measure.mjs` (`cd spikes/tx-size && npm start`).
- It only builds the transaction and measures it. Nothing is signed or sent, and nothing is deployed.
- Data comes from three public sources, none needing an API key:
  - Jupiter lite API (`/swap/v1/quote` and `/swap/v1/swap-instructions`)
  - GeckoTerminal trending pools, for real long-tail mints
  - Mainnet RPC `getMultipleAccounts`, for the lookup-table (ALT) contents
- The size is counted by hand and cross-checked byte for byte against `VersionedTransaction.serialize()`.

## What the transaction contains
`[Jupiter compute budget] → Ed25519 verify (80-byte attestation) → guard_begin → [Jupiter setup] → swap → [cleanup] → guard_end`

| Part | Content |
|---|---|
| Ed25519 ix | 16-byte header + 32-byte pubkey + 64-byte signature + 80-byte message = 192 bytes of data |
| `guard_begin` | 8 accounts (user, rules PDA (w), mint, 2 pool vaults, instructions sysvar); 9 bytes of data |
| `guard_end` | 3 accounts (user, rules PDA (w), user's output ATA); 8 bytes of data |
| User | A dummy wallet with no ATA, so Jupiter adds a "create ATA" setup ix. This is the **worst case**; a real user who already holds the token gets a smaller transaction. |

## Results (0.01 SOL → token, slippage 300 bps)
| Token | Route setting | Hops | DEX | Jupiter only | Guarded | Headroom |
|---|---|---|---|---|---|---|
| BONK (control) | any | 1 | Scorch | 579 | 935 | 297 |
| BEAT | any | 1 | Meteora DLMM | 642 | 1030 | 202 |
| CALYPSO | any (no limit) | **3** | BisonFi + DLMM | 867 | **1223** | **9** |
| CALYPSO | maxAccounts 32 | 2 | BisonFi + DLMM | 775 | 1131 | 101 |
| CALYPSO | maxAccounts 24 | 1 | Meteora DLMM | 580 | 968 | 264 |
| ANT | any | 2 | PancakeSwap + GoonFi | 758 | 1114 | 118 |
| ANT | maxAccounts 24 | 2 | Whirlpool + GoonFi | 661 | 1017 | 215 |
| Punch | any | 1 | Meteora DLMM | 674 | 1062 | 170 |
| PENGUIN | any | 1 | Whirlpool | 653 | 1041 | 191 |

**The guard layer's fixed cost is about 356–388 bytes:**

| Item | Bytes |
|---|---|
| Ed25519 ix data | 192 |
| New static keys: guard program, Ed25519 program, rules PDA, instructions sysvar | 4 × 32 |
| Instruction headers and account indexes | the rest |

## Decisions
1. **Call Jupiter with `maxAccounts=24`** and `restrictIntermediateTokens=true`. Unlimited multi-hop routes leave only 9 bytes of headroom, which is too thin.
2. **Fallback chain in the app:**
   - Build the transaction, then measure it.
   - If it is over 1232 bytes, retry with `maxAccounts=20`, then with `onlyDirectRoutes=true`.
   - If it still does not fit, fail closed and show "No route fits a guarded transaction"; never fall back to an unguarded swap.
3. **Keep the attestation at 80 bytes:**
   - mint (32 bytes)
   - expiry slot (8 bytes)
   - price (8 bytes)
   - top10 %, pool age, sell/buy, gt_score (about 16 bytes)
   - a 16-byte prefix of the raw-JSON hash

   Each extra byte comes straight out of the headroom.
4. **A project lookup table (ALT) is optional.** Program IDs must stay static keys, so an ALT could only absorb the instructions sysvar (31 bytes saved minus about 34 bytes of overhead). Not worth it.

## Remaining unknowns
- The two "vault" accounts in `guard_begin` are stand-ins taken from the swap instruction. The real program has to know which accounts are the pool reserves for each DEX: Meteora DLMM, Whirlpool, Raydium, PumpSwap. It needs a per-DEX layout table; or the vaults can be passed as accounts and their owner and mint checked.
- Token-2022 mints use a different ATA derivation. Size impact is about zero, but `guard_end` must handle both token programs.
- Compute units have not been measured yet: Ed25519 introspection plus two account reads. Check this in the program's tests.

## Since then

The measurements above are from the spike and stay as they were. What became of the decisions and the open questions:

- **Pool vaults:** the vaults are passed as accounts. The program checks that they are token accounts for the token and the quote mint under one authority and not the user's (`InvalidPoolVault`), and after the swap that the trade really went through them (`SwapBypassedPool`). See `docs/guard-program.md`.
- **Token-2022:** handled, including its extensions; the local tests buy a Token-2022 mint.
- **Compute units:** measured, about 16k for `guard_begin` and 7k for `guard_end` (`docs/guard-program.md`).
- **Routes:** the guard binds one pool, so every Jupiter call asks for a single-pool route with `maxAccounts=24` (`backend/src/quote.ts`, `scripts/jupiter-fork.ts`). The fallback chain of decision 2 was not built: the app's mainnet mode is view-only and never builds a transaction. With real Jupiter swaps on copied mainnet pools, guarded buys were 874–1081 bytes, inside the 1232-byte limit.
