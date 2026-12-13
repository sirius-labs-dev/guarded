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
| WebSocket URL | `wss://stream.coingecko.com/v1`, with the `x-cg-pro-api-key` header (or the `x_cg_pro_api_key` query parameter, which is **server-side only**). Ping every 10 s. |
| WebSocket channels | `OnchainTrade` (G2), `OnchainPoolStats` (G5, pushed about 7 s after a swap), `OnchainSimpleTokenPrice` (G1), `OnchainOHLCV` (G3), `OnchainNewToken` (G4, Analyst and above). Pool key format: `solana:<pool_address>`. |
| Liquidity events path | `GET /onchain/networks/solana/pools/{pool}/liquidity_events`. Parameters: `kind=add\|remove`, `volume_in_usd_greater_than`, `cursor`, `per_page` ≤ 50. Covers **only PumpSwap and Meteora DAMM v2**, with history from May 2026. **A direct source for the rug alarm** (large `remove` events). |

## Endpoints we use
- **`/onchain/networks/solana/tokens/{mint}/info`**
  - Fields: `mint_authority`, `freeze_authority`, `is_honeypot` (true/false/"unknown"), `gt_score`, `gt_score_details`, `gt_verified`, `holders.count`, `holders.distribution_percentage` (`top_10`, `11_20`, `21_40`, `rest` on Solana), `developer_address`, `developer_holding_percentage`, `launchpad_details` (graduation).
  - `holders` is beta. **Don't rely on `is_honeypot` on Solana** (megafilter's `no_honeypot` check doesn't support Solana either).
- **`/onchain/networks/solana/tokens/{mint}/top_holders`**: `holders` up to 40 on Solana, `include_pnl_details`. Beta.
- **`/onchain/networks/solana/tokens/{mint}/holders_chart`**: `days` = 7, 30 or max. Beta.
- **`/onchain/networks/solana/pools/{pool}`**: `reserve_in_usd`, `pool_created_at`, `locked_liquidity_percentage` (updated daily), and `transactions.{m5,m15,m30,h1,h6,h24}` with buys, sells, buyers and sellers. Sell/buy ratio comes from here.
- **`/onchain/pools/megafilter`**: for "safer alternatives". Filters: `networks=solana`, `reserve_in_usd_min`, `pool_created_hour_min`, `top_10_holders_percentage_max`, `holder_count_min`, `sell_tax_percentage_max`, `checks=good_gt_score` (GT score ≥ 75). There is no mint/freeze authority filter, so check those ourselves.

## Rules from the Builder Kit page
- Show "**Data by CoinGecko API**" wherever data appears. The attribution-guide URL in the docs returns 404, so find the right link before release.
- Never commit the key. Keep it in `.env` and provide an `.env.example`. A leaked key removes the entry.
- A Builder Kit recipe with a new skin is not considered.

## Developer tools (optional)
- CoinGecko MCP: `https://mcp.pro-api.coingecko.com/mcp` (with the key) or the npm package `@coingecko/coingecko-mcp`. Calls spend credits.
- Agent skill: https://docs.coingecko.com/ai-integration/agent-skill
