# CoinGecko API notes (checked 13 Dec 2026)

Sources:
- https://docs.coingecko.com
- the Builder Kit page (https://faint-thicket-5vqq.here.now/)
- the `/key` endpoint, called with our own key

## Our key
- **Base URL:** `https://pro-api.coingecko.com/api/v3`
- **Header:** `x-cg-pro-api-key`
- **Location:** `~/coingecko-key.txt`. Never print it, commit it or bundle it.
- **`/ping`:** HTTP 200.
- **`/key`:** plan "Other" (the hackathon Analyst grant), 500 requests per minute, 500,000 monthly credits.

## Open questions from judge-review.md, now answered
| Question | Answer |
|---|---|
| Is WebSocket on our plan? | **Yes.** WebSocket comes with "Basic plan & above". The Analyst tier allows 10 connections and 100 subscriptions per channel per socket. It costs 0.1 credit per message and is beta (not covered by the SLA). |
| WebSocket URL | `wss://stream.coingecko.com/v1`, with the `x-cg-pro-api-key` header (or the `x_cg_pro_api_key` query parameter, which our backend uses and never logs). The server sends a JSON `{"type":"ping"}` every 10 s; no answer is needed (a socket stayed open 45 s without one on 14 Dec). |
| WebSocket channels | `OnchainTrade` (G2), `OnchainPoolStats` (G5, pushed about 7 s after a swap), `OnchainSimpleTokenPrice` (G1), `OnchainOHLCV` (G3), `OnchainNewToken` (G4, Analyst and above). Pool key format: `solana:<pool_address>`. |
| Liquidity events path | `GET /onchain/networks/solana/pools/{pool}/liquidity_events`. Parameters: `kind=add\|remove`, `volume_in_usd_greater_than`, `cursor`, `per_page` ≤ 50. Covers **only PumpSwap and Meteora DAMM v2**, with history from May 2026. Not used (see "Looked at, not used"). |

## Endpoints the backend uses
The calls are in `backend/src/token.ts`; `backend/README.md` says what each figure is used for.

- **`/onchain/networks/solana/tokens/{mint}/info`**
  - Fields: `mint_authority`, `freeze_authority`, `is_honeypot` (true/false/"unknown"), `gt_score`, `gt_score_details`, `gt_verified`, `holders.count`, `holders.distribution_percentage` (`top_10`, `11_20`, `21_40`, `rest` on Solana), `developer_address`, `developer_holding_percentage`, `launchpad_details` (graduation).
  - `holders` is beta. **Don't rely on `is_honeypot` on Solana** (megafilter's `no_honeypot` check doesn't support Solana either).
- **`/onchain/networks/solana/tokens/{mint}/pools`**: the token's pools, to find its SOL pool with the largest reserve.
- **`/onchain/networks/solana/pools/{pool}`**: `reserve_in_usd`, `pool_created_at`, `locked_liquidity_percentage` (updated daily), and `transactions.{m5,m15,m30,h1,h6,h24}` with buys, sells, buyers and sellers. Sell/buy ratio comes from here.
- **`/onchain/networks/solana/pools/{pool}/ohlcv/hour`**: the last 24 hourly closes, for the report's price chart.
- **WebSocket `OnchainSimpleTokenPrice`**: the rug alarm (see the last section).

## Looked at, not used
Read while planning, on 13 Dec. Guarded does not call these; they are kept here for a later version.

- **`/onchain/networks/solana/tokens/{mint}/top_holders`**: `holders` up to 40 on Solana, `include_pnl_details`. Beta.
- **`/onchain/networks/solana/tokens/{mint}/holders_chart`**: `days` = 7, 30 or max. Beta.
- **`/onchain/pools/megafilter`**: planned for "safer alternatives", not built. Filters: `networks=solana`, `reserve_in_usd_min`, `pool_created_hour_min`, `top_10_holders_percentage_max`, `holder_count_min`, `sell_tax_percentage_max`, `checks=good_gt_score` (GT score ≥ 75). There is no mint/freeze authority filter, so check those ourselves.
- **`/onchain/networks/solana/pools/{pool}/liquidity_events`**: see the table above. It would be a direct signal for the rug alarm, but it covers only two DEXes, so the alarm watches the reserve on the WebSocket instead.

## Rules from the Builder Kit page
- Show "**Powered by CoinGecko API**", linked to https://www.coingecko.com/en/api, wherever data appears (attribution guide: https://brand.coingecko.com/resources/attribution-guide).
- Never commit the key. Keep it in `.env` and provide an `.env.example`. A leaked key removes the entry.
- A Builder Kit recipe with a new skin is not considered.

## Developer tools (optional)
- CoinGecko MCP: `https://mcp.pro-api.coingecko.com/mcp` (with the key) or the npm package `@coingecko/coingecko-mcp`. Calls spend credits.
- Agent skill: https://docs.coingecko.com/ai-integration/agent-skill

## WebSocket protocol, as verified live on 13 Dec 2026

Used by the rug alarm (`backend/src/cg-stream.ts`).

1. Connect to `wss://stream.coingecko.com/v1` with the key. The server sends `{"code":3000,"message":"Connection established"}` and `{"type":"welcome"}`.
2. Subscribe to a channel: `{"command":"subscribe","identifier":"{\"channel\":\"OnchainSimpleTokenPrice\"}"}`. The server answers `{"type":"confirm_subscription"}`.
3. Send the keys to stream: `{"command":"message","identifier":<same>,"data":"{\"network_id:token_addresses\":[\"solana:<mint>\"],\"action\":\"set_tokens\"}"}`. Pool channels use `network_id:pool_addresses` and `set_pools`. Remove keys with `unset_tokens` / `unset_pools`.
4. Data arrives as bare objects:
   - **G1** `OnchainSimpleTokenPrice`: `p` price in USD, `r` reserve in USD of the token's most liquid pool, `tr` total reserve, `pa` that pool's address, `m` market cap, `v` 24 h volume, `t` Unix seconds. About one message every 1 to 3 seconds on an active token.
   - **G2** `OnchainTrade`: `ty` (`b` or `s`), `pc` price in SOL, `vo` volume in USD, `tx` transaction, `t` in milliseconds.
   - **G5** `OnchainPoolStats`: buys, sells and volumes per window (`m5` to `h24`). It carries no reserve and no price.
5. The server sends `{"type":"ping"}` every 10 seconds. A client that hears nothing for about 30 seconds should reconnect and subscribe again.

The rug alarm watches `r` and `p` from G1: one subscription per token gives both signals.
