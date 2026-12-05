# Stack Alpha Backtester

**Honest, survivorship-bias-free strategy validation for Solana.**

A backtester that replays a token-scanning / trading rule set over real Solana pool history — **including the pools that have since died, which Coingecko retains** — and shows the true expectancy after fees and slippage, so traders stop fooling themselves with paper gains.

> Built for the **Long Tail: Trading & Financial Markets** track (Coingecko × Superteam, Solana, Dec 2026).

---

## The problem

Every Solana trading bot and screener looks like a winner, because the losers disappear. Dead pools, rugged tokens, and trades you couldn't actually have exited vanish from the history, so backtests show "2x/3x/5x" that were never real.

We hit this ourselves: our live scanner's "winners" averaged a **1.41× paper peak nobody could bank**. This tool measures what you'd actually have made.

## What it does

1. You give it a rule set (take-profit / stop-loss / trailing-stop, trade size, fees).
2. It loads the **real calls** our live scanner fired — logged at discovery time for every candidate it saw, not just the survivors (so the universe is bias-free).
3. For each call it pulls **Coingecko onchain OHLCV + trades** — *including pools that have since died* — and simulates entry at the real alert time and exit by the rules.
4. It sizes every fill against pool liquidity so **slippage and fees are charged honestly**, and haircuts the exit when the pool couldn't actually absorb the sell.
5. It reports the truth: win rate, median vs. mean return, max drawdown, per-trade fee/slippage drag, and a **survivorship delta** — the gap between the paper peak and what was realistically sellable.

![Dashboard](docs/screenshot-dashboard.png)
![Paper vs realized scatter](docs/screenshot-scatter.png)

## How Coingecko API is used

Coingecko is the data engine — every number on screen comes from it. Server-side only (`x-cg-pro-api-key`, never shipped to the browser):

| Endpoint | Used for |
|---|---|
| `/onchain/networks/solana/pools/{pool}/ohlcv/{hour}` | Historical price path per call — **works for dead pools** |
| `/onchain/networks/solana/pools/{pool}/trades` | Gauging realistic sell-side liquidity |
| `/onchain/networks/solana/tokens/{mint}/pools` | Resolving the canonical pool for a token |
| `/ping` | Key liveness |

**Why it's core:** a survivorship-bias-free backtest is *impossible* without a source that retains OHLCV for pools that have since died. Free sources (DexScreener, Birdeye) drop them. Coingecko keeps them — that retention is the whole foundation of this product.

## How Solana is used

Solana-only. All data is Solana onchain (network `solana`): DEX pools, trades, and token data across Solana launchpads and DEXes. The strategy under test is our live Solana autopilot's exact rule set.

## How it works (methodology & assumptions)

Shown in the UI next to the results, because the track's lens is *"are the numbers right, and is the risk handled?"*:

- **Entry:** the real alert timestamp and recorded entry price from the scanner's log.
- **Exit:** mirrors the live autopilot — take-profit (full exit at 2×), stop-loss, trailing stop, else "unresolved" at the end of the hold window.
- **Intrabar tie-break:** if a stop and the take-profit both fall inside one candle, we assume the **stop filled first** (conservative).
- **Fills:** constant-product price impact sized against pool reserves, plus swap + network fees, on both entry and exit.
- **Sellability:** exit liquidity scales with price; if the pool can't absorb the sell (≥90% impact), the position is marked **unsellable** and recovers ~0 (honeypot/rug reality).

## Quickstart

```bash
npm install
cp .env.example .env.local        # add your Coingecko API key
npm run dev                        # http://localhost:3000
```

`.env.local`:
```
COINGECKO_API_KEY=CG-...           # your key — never commit this
COINGECKO_BASE_URL=https://pro-api.coingecko.com/api/v3
```

The recorded-call snapshot (`data/recorded-calls.json`) is committed, so a fresh clone runs with **only a Coingecko key** — no database.

Run a backtest from the API directly:
```bash
curl "http://localhost:3000/api/backtest?limit=40&tpPct=100&slPct=25"
```

## Data provenance

`data/recorded-calls.json` is a read-only snapshot of the real calls our live Stack Alpha scanner fired (372 calls out of 124,532 candidates it logged). It was exported once with `scripts/export-recorded-calls.ts` against the scanner's Postgres; the app itself never touches a database.

## Built from Dec 1

This is a **new, standalone project** built for the hackathon (first commit Dec 2026). It is separate from the existing Stack Alpha scanner/bot; it only *reads a snapshot* of that system's recorded calls as its bias-free test universe. The backtester engine, fill model, API, and UI are all new.

## Attribution

Market data by [Coingecko](https://www.coingecko.com). This product uses the Coingecko API but is not endorsed or certified by Coingecko.
