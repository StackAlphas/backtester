# Stack Alpha Backtester

**Honest, realtime, survivorship-bias-free strategy validation for Solana — plus a live survivor
leaderboard and a wallet execution-quality report.**

Every Solana backtest lies, because the losers disappear. Dead pools, rugged tokens, and fills you
couldn't actually have made vanish from history, so backtests show 3×/5× that were never real. Stack
Alpha replays rules over **real Coingecko pool history — including pools that have since died, which
Coingecko keeps** — and charges honest fees, slippage, and a sellability haircut, so you see what you
could *actually* have banked.

> Built for the **Long Tail: Trading & Financial Markets** track (Coingecko × Superteam, Solana, Dec 2026).

**Live:** [stackalpha.xyz](https://stackalpha.xyz) · **Demo video:** [youtu.be/wor0-zn_QyU](https://youtu.be/wor0-zn_QyU)

### Backtested discovery: tokens an honest backtest would actually have profited on (not a generic list)
![Backtested discovery](screenshots/01-backtested-discovery.png)

### The Reality Check + Reality Score: paper gains vs. what you could actually have banked
![Reality Check](screenshots/02-reality-check.png)

| Buy any token onchain | Funding & basis monitor | LP position planner |
|:---:|:---:|:---:|
| ![Buy onchain](screenshots/03-buy-onchain.png) | ![Funding & basis](screenshots/04-funding-basis.png) | ![LP planner](screenshots/05-lp-planner.png) |

<img src="screenshots/06-mobile.png" alt="Mobile" width="300" />

---

## What it does

- **Top-survivor leaderboard (live).** Scans current Solana pools and surfaces the top memecoins that
  are *young enough* (max-age selector: 24h / 7d / 2w / 1m), have **1,000+ real 24h traders**, and
  **aren't rugs** (not a honeypot, no live freeze authority, sellable) — each with the transparent
  checks that qualified it. One click backtests your rules on any of them.
- **Realtime backtester.** Paste any Solana token (or pick a survivor) and test take-profit /
  stop-loss / trailing rules over real history. Entry price is resolved live from Coingecko; fills
  charge per-side fees and constant-product slippage; the exit is haircut by **real traded volume**
  so a paper "winner" in a dead pool is correctly marked unsellable.
- **The Reality Check + Reality Score.** The result animates the paper multiple ticking up, then
  collapsing to what was realizable, with the survivorship gap. The Reality Score (0–100) is the
  share of the paper peak you could actually bank.
- **Robustness sweep.** A take-profit × stop-loss heatmap so you see a robust *region*, not one
  overfit cell.
- **Wallet execution-quality report.** Connect a Solana wallet (sign-in with Solana) and analyze your
  own recent swaps against the market price at each fill — the hidden cost of slippage.
- **Export & share.** CSV/JSON export and a shareable permalink that reproduces any run.
- **Play / Pro** display modes (your choice): dopamine or dense-and-quiet.

## How Coingecko API is used

Coingecko is the data engine — every number on screen comes from it, live. Server-side only
(`x-cg-pro-api-key`, never shipped to the browser), with an in-process TTL cache (short for live
feeds, session-long for immutable historical OHLCV).

| Endpoint | Used for |
|---|---|
| `/onchain/pools/megafilter?networks=solana` | Candidate discovery, server-side filtered (exclusive endpoint) |
| `/onchain/networks/solana/new_pools`, `/trending_pools` | Candidate discovery (young + trending) |
| `/onchain/networks/solana/tokens/{mint}/info` | Holders, top-10 concentration, `is_honeypot`, mint/freeze authority, launchpad, GT score |
| `/onchain/networks/solana/tokens/{mint}/pools` | Resolving the canonical pool for a token |
| `/onchain/networks/solana/pools/{pool}/ohlcv/{hour\|minute}` | Price path per backtest — **works for dead pools**; minute candles for honest intrabar fills |
| `/onchain/networks/solana/pools/{pool}/trades` | Sell-side liquidity context |
| `/onchain/networks/solana/wallets/{address}/trades` | The wallet execution-quality report |

**Why it's core:** a survivorship-bias-free backtest is *impossible* without a source that retains
OHLCV for pools that have since died. Free sources drop them; Coingecko keeps them — that retention
is the whole foundation of this product.

## How Solana is used

Solana end to end. All market data is Solana onchain (network `solana`): DEX pools, trades, OHLCV,
token security and holder data across Solana launchpads and DEXes. Beyond data, the user **connects a
Solana wallet and signs a message to sign in** (verified server-side with Ed25519), which unlocks the
**wallet execution-quality report** over their own onchain swaps.

## Architecture

Single Next.js app — UI in `app/`, data APIs as Next route handlers in `app/api/*`, and the engine
in `lib/` (universe sources, Coingecko client + cache, simulation, discovery, sweep, wallet
execution, Solana auth). One command runs everything. The Coingecko key is server-only env (never
`NEXT_PUBLIC_`, so it never reaches the client bundle). `lib/` is framework-neutral, so the API can
be split into a standalone service later without touching the engine.

```
Browser ──▶ Next.js (app/ UI + app/api routes + lib/ engine) ──▶ Coingecko
```

## Quickstart

```bash
npm install
cp .env.example .env.local        # add your Coingecko API key
npm run dev                        # http://localhost:3000
npm test                          # engine unit tests (Vitest)
```

`.env.local`:
```
COINGECKO_API_KEY=CG-...           # your key — never commit this
COINGECKO_BASE_URL=https://pro-api.coingecko.com/api/v3
```

The leaderboard and a demo backtest run on landing with just a Coingecko key. A committed snapshot
(`data/recorded-calls.json`) provides a zero-config bias-free demo universe; all other paths are
live. Sessions, activity events, and saved-run snapshots persist to **Neon Postgres** via
`DATABASE_URL` (the Neon serverless driver); set it to enable those features.

## Deploy (Vercel)

1. Push to a public GitHub repo.
2. Import it in Vercel (Next.js is auto-detected — no config needed).
3. Set environment variables in the Vercel project:
   - `COINGECKO_API_KEY` = your key (server-only; never exposed to the client)
   - `COINGECKO_BASE_URL` = `https://pro-api.coingecko.com/api/v3`
   - `DATABASE_URL` = your Neon Postgres URL (persists sessions, activity events, saved runs)
   - optional: `SESSION_ENC_KEY` (64 hex) to encrypt IP/geo at rest, `ADMIN_TOKEN` for the internal view
4. Deploy. Backtesting/discovery need only the Coingecko key; sessions + saved-run snapshots use Neon.

> Note: the backtest/discovery routes declare a longer `maxDuration` for large runs. On Vercel's
> smaller tiers a very large cold run can hit the function time limit; the demo-universe run is
> sized to finish quickly and single-token runs are fast.

### API routes

`POST /api/backtest` · `GET /api/discovery` · `POST /api/sweep` · `GET /api/trade-path` ·
`POST /api/auth/solana` · `GET /api/wallet/execution` · `GET /api/og`

## Methodology & assumptions (shown next to results)

- **Entry:** resolved from the real Coingecko candle at the entry time (validated against the candle
  hi/lo band, since volatile hours make the close misleading).
- **Intrabar fills:** minute candles over the first 16h of the hold (hourly after) so take-profit vs
  stop-loss ordering is honest; conservative stop-first tie-break inside the finest candle.
- **Fills:** constant-product price impact sized against pool reserves, plus swap + network fees, on
  both sides.
- **Sellability:** exit depth is capped by **real traded volume** in the 6h around exit — a pool whose
  volume has collapsed can't absorb the sell, so its paper "winner" is marked unsellable (recovers ~0).
- **Reality Score:** the share of the mean paper peak that survived into mean realized return.

## Built from 1 Dec 2026

New, standalone project built for the hackathon. It is separate from the pre-existing Stack Alpha
scanner; it only *reads a committed snapshot* of that scanner's recorded calls as one bias-free demo
universe. The engine, fill model, discovery screener, wallet sign-in + execution report, API, and UI
are all new.

## Attribution

Market data by [Coingecko](https://www.coingecko.com). This product uses the Coingecko API but is not
endorsed or certified by Coingecko. Not financial advice — results show methodology, not a recommendation.
