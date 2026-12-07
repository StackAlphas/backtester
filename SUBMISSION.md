# Stack Alpha Backtester: Superteam Earn submission

**Track:** Long Tail: Trading & Financial Markets with Coingecko Data (Solana)

**One-liner:** Honest, realtime, survivorship-bias-free strategy validation for Solana: discover
the memecoins that *actually* survived, backtest your exit rules on real pool history (dead pools
included), and see what you could really have banked after fees, slippage, and sellability.

## Links

- **Live app:** https://stackalpha.xyz
- **Repo:** https://github.com/StackAlphas/backtester
- **Demo video (≤3 min):** _<add your YouTube/Loom/X link>_

## The problem

Most Solana backtest lies, because the losers disappear. Dead pools, rugged tokens, and fills you
couldn't actually have made vanish from history, so backtests brag about 3×/5× that were never real.

## What it does

- **Backtested discovery (the headline):** instead of a generic coin list, the system runs an honest
  Balanced-strategy backtest (TP 100% / SL 25% / 14d) over the last 14 days on live tokens and
  tokenized stocks, and surfaces only the few that would *actually* have profited after dead pools,
  fees, slippage and sellability — each with its real realized multiple, an "N of M passed" count,
  and a clear "what would have happened, not a prediction" label.
- **Live top-survivor leaderboard:** scans current Solana pools and surfaces the top memecoins that
  are young enough, have 1,000+ real 24h traders, and aren't rugs (not a honeypot, no live freeze
  authority, still sellable), each with the transparent checks that qualified it.
- **Realtime, honest backtester:** paste any token or pick a survivor; entry resolved live from
  Coingecko, **minute-resolution intrabar fills**, constant-product slippage, and an exit haircut by
  **real traded volume** so a paper "winner" in a dead pool is correctly marked unsellable.
- **The Reality Check & Reality Score:** the paper multiple animates up, then collapses to what was
  realizable, with the survivorship gap. Plus realized **percentile distribution** and an **entry
  survivorship funnel**.
- **Robustness sweep:** a TP×SL heatmap showing a robust region, not one overfit cell.
- **Wallet execution-quality report:** connect a Solana wallet (sign-in with Solana) and analyze
  your own recent swaps vs the market price at each fill: the hidden cost of slippage.
- **Share:** OG result card, reproducible permalink, saved-run snapshots, CSV/JSON export.
- **LP position planner:** for a token's Raydium / Orca / Meteora pools, estimate fee APR vs impermanent loss from real volume and price history, ranked by net return.
- **Funding and basis monitor:** perpetual funding rates, open interest and basis vs spot across the venues Coingecko covers, with divergence alerts (SOL / BTC / ETH).
- **Tokenized-asset premium tracker:** the premium/discount of xStocks on Solana vs their reference price (e.g. NVDAx vs NVDA), inline in the Stocks table with alerts.
- **Buy any token onchain:** found a token you like? Connect your wallet, review the Jupiter quote (expected amount, minimum received, price impact, route), then sign. The swap settles on Solana; you get a transaction link.

## How Coingecko API is used

Coingecko is the data engine: every number comes from it, live, server-side. Endpoints:

- `/onchain/pools/megafilter?networks=solana`, `/onchain/networks/solana/{new_pools,trending_pools}`: discovery
- `/onchain/networks/solana/tokens/{mint}/info`: holders, top-10, `is_honeypot`, mint/freeze authority, launchpad
- `/onchain/networks/solana/tokens/{mint}/pools`: canonical pool resolution
- `/onchain/networks/solana/pools/{pool}/ohlcv/{hour|minute}`: price path **including dead pools**; minute candles for honest intrabar fills
- `/onchain/networks/solana/pools/{pool}/trades`: sell-side liquidity
- `/onchain/networks/solana/wallets/{address}/trades`: the execution-quality report
- `/derivatives` + `/simple/price`: perpetual funding, open interest and basis vs spot (funding & basis monitor)

**Why it's core:** a survivorship-bias-free backtest is impossible without a source that retains
OHLCV for pools that have since died. Free sources drop them; Coingecko keeps them.

## How Solana is used

All market data is Solana onchain (network `solana`): DEX pools, trades, OHLCV, token security and
holder data across Solana launchpads and DEXes. Beyond data, the user **connects a Solana wallet and
signs a message to sign in** (verified server-side with Ed25519), unlocking the **wallet
execution-quality report** over their own onchain swaps. They can also **buy any token directly**:
the app builds a Jupiter swap, the user **signs and sends the transaction** from their wallet, and it
**settles onchain** (they pay in SOL). So the project uses Solana onchain data, wallet sign-in, and a
real signed, paid, onchain transaction.

## Built during the hackathon (from 1 Dec 2026)

New, standalone project built for the hackathon. It is separate from the pre-existing Stack Alpha
scanner; it only *reads a committed snapshot* of that scanner's recorded calls as one bias-free demo
universe. The engine, fill model, discovery screener, wallet sign-in + execution report, sessions,
API, and UI are all new.

## Run it

```bash
npm install
cp .env.example .env.local   # add your Coingecko API key
npm run dev                  # http://localhost:3000
npm test                     # 21 engine unit tests
```

No database required. See the repo `README.md` for full setup, methodology, and deploy steps.

## Attribution

Market data by [Coingecko](https://www.coingecko.com). Uses the Coingecko API; not endorsed or
certified by Coingecko. Not financial advice. Results show methodology, not a recommendation.
