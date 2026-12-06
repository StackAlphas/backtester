# Module 10 — Discovery: top-survivor leaderboard

> **Lead milestone:** M1 (core) · **Status:** Planned
> Requested as an "extra" — folded in as a first-class discovery surface and the product's top of funnel.

## Why this matters (the product loop)

The backtester answers *"would my rules have worked on these tokens?"* This module answers the
question that comes **before** it: *"which tokens are even worth testing?"* Together they form the
loop:

```
DISCOVER top survivors  →  one-click BACKTEST your rules on them  →  SHARE / SAVE the result
   (Module 10)                    (Modules 01–05)                        (05, 07)
```

A survivor leaderboard is also the most immediately *useful* surface for a stranger — something
they'd open daily — and it reuses the honesty engine ([03](../implemented/03-simulation-engine.md)) so "survived"
means *actually sellable*, not "still has a chart."

## Feature spec

A screen that surfaces the **top 5 Solana memecoins that survived**, within a **user-selected
max token age**, each shown with the **checks that qualified it**.

### Inputs
- **Max token age selector:** `24h` · `7d` · `2w` · `1m` — show only tokens **no older than** the
  selected age (confirmed: this selector is a *max age* filter, not a performance lookback).
- Two **default leaderboards always shown:** *Top performers today* (24h return) and *this week*
  (7d return).
- Optional thresholds surfaced but pre-filled with the defaults below.

### Qualification checks (every candidate must pass; all shown per coin)
> All fields below **confirmed live in V4** ([09](../implemented/09-testing-validation.md)).

| Check | Rule | Source (confirmed) |
|---|---|---|
| **Max token age** | Pool/token created within the selected age (24h / 7d / 2w / 1m) | pool `pool_created_at` (present 10/10; already parsed in [onchain.ts](../../lib/coingecko/onchain.ts)) |
| **Traders > 1000 (24h)** | **24-hour `unique_traders` > 1000** — native field, no buyers+sellers summing | pool `transactions.h24.unique_traders` |
| **Survived / not a rug** | Not a honeypot, no live freeze authority, still sellable (exit impact < ceiling), liquidity above floor | `is_honeypot`, `freeze_authority`, `mint_authority` (token info) + [03](../implemented/03-simulation-engine.md) sellability engine |
| **OHLCV available** | Candle coverage present for the token (no large gaps) | OHLCV ([02](../implemented/02-coingecko-client-cache.md)) |
| **Liquidity floor** | `reserve_in_usd` ≥ threshold (default $10k) | pool attributes (also filterable at source via megafilter `reserve_in_usd_min`) |
| **Concentration (optional)** | Top-10 holders ≤ threshold (e.g. 20%) | `holders.distribution_percentage.top_10` |
| **Memecoin scope** | Solana onchain token; meme/launchpad origin | `launchpad_details` (confirmed field) |
| **Quality (optional, shown)** | GeckoTerminal trust score surfaced | `gt_score`, `gt_verified` |

### Output
- **Top 5 only** of the scanned, qualified set — a curated shortlist, not a firehose.
- Each row: symbol, performance over the window, trader count, liquidity, and a **decision-log
  of the checks** (✓/✗ with the actual numbers, mirroring the reference recipe's check display).
- Each row has a **"Backtest this"** action that seeds a `TokenListSource` run ([01](../implemented/01-universe-sources.md)).

### Ranking metric — *survivor-adjusted* performance
Among the qualified (young-enough, survived, >1000 24h-traders) set, rank by **realistic** return,
not paper peak: compute return from OHLCV (24h for the *today* board, 7d for the *this week*
board, else over the token's available history up to the age cap), then **haircut by sellability**
(the same exit-depth logic as the engine) so the leaderboard shows "gains you could actually have
banked." This is the honesty thesis applied to discovery — a real differentiator vs every other
"top gainers" list.

## Coingecko endpoints / tools — ✅ all confirmed live (V4, [09](../implemented/09-testing-validation.md))

| Need | Endpoint (confirmed) |
|---|---|
| Candidate discovery (filtered) | **`/onchain/pools/megafilter?networks=solana`** — exclusive; supports `reserve_in_usd_min`, `sort=h24_volume_usd_desc`, pagination. (Note: `/onchain/networks/solana/pools/megafilter` is **404** — use the `?networks=` form.) |
| Candidate discovery (fallback) | `/onchain/networks/solana/trending_pools`, `/onchain/networks/solana/pools` |
| **24h traders** | pool `transactions.h24.unique_traders` (native field — no summing) |
| Price change, liquidity, volume | `price_change_percentage.{m5,m15,m30,h1,h6,h24}`, `reserve_in_usd`, `volume_usd.h24` |
| **Token age** | pool `pool_created_at` |
| Holders, concentration, rug signals, launchpad | `/onchain/networks/solana/tokens/{mint}/info` → `holders.count`, `holders.distribution_percentage.top_10`, `is_honeypot`, `mint_authority`, `freeze_authority`, `gt_score`, `gt_verified`, `launchpad_details` |
| Board performance | `/onchain/networks/solana/pools/{pool}/ohlcv/day` (7d return from daily candles) |
| Survival / sell-depth | `/onchain/networks/solana/pools/{pool}/trades` + current `reserve_in_usd` |

**Modelling notes (resolved in V4):**
- **Traders = `transactions.h24.unique_traders`** (per token, 24h). Confirmed present; **no
  multi-day aggregation and no buyers+sellers summing** needed.
- **Age** from `pool_created_at`; a token with multiple pools uses the canonical pool.
- **Rug/survival** gets stronger signals than liquidity alone: `is_honeypot`, live
  `freeze_authority`/`mint_authority`, plus the sellability haircut from [03](../implemented/03-simulation-engine.md).
- Price change: 24h board from `price_change_percentage.h24`; 7d board from daily OHLCV.

## Architecture

- **`DiscoveryScreener`** pipeline (`lib/discovery/`): (1) pull candidates (megafilter/top pools),
  (2) hydrate each with pool + token + OHLCV, (3) run the qualification checks, (4) rank by
  survivor-adjusted performance, (5) take top 5, (6) attach the per-coin check log.
- Feeds a **`DiscoverySource`** adapter so a discovered coin flows straight into the backtester's
  `UniverseSource` ([01](../implemented/01-universe-sources.md)) — one honesty engine, shared cache ([02](../implemented/02-coingecko-client-cache.md)).
- Results are **cacheable/snapshotable** per window+date ([07](../implemented/07-persistence-data-model.md)) so the
  daily/weekly boards are cheap and shareable, and the leaderboard the judges see is reproducible.

## Tasks

- [ ] `[M0-lite]` A **"Trending survivors" starter universe** button in the BYO picker — a small
      curated set from top pools, no full screener yet — so the self-serve MVP has a zero-typing path.
- [ ] `[M1]` `lib/discovery/screener.ts`: candidate pull → hydrate → checks → rank → top 5.
- [ ] `[M1]` Qualification checks module reusing [03](../implemented/03-simulation-engine.md)'s sellability/fill logic
      for the "survived" test; emit a structured check log per coin.
- [ ] `[M1]` **Max-age selector** (24h/7d/2w/1m) filtering candidates by `pool_created_at`; board
      returns from OHLCV (24h / 7d).
- [ ] `[M1]` `GET /api/discovery?window=7d` route; cache results per `(window, date)`.
- [ ] `[M1]` `DiscoverySource` adapter → `UniverseSource` ([01](../implemented/01-universe-sources.md)); "Backtest
      this" wiring.
- [ ] `[M1]` Discovery UI: two default boards (today/week) + window selector + top-5 cards with the
      check log ([06](../implemented/06-frontend-ui.md)).
- [ ] `[M1]` **V4 probe** first ([09](../implemented/09-testing-validation.md)): confirm megafilter params, trader-
      count fields, and multi-day aggregation feasibility.
- [ ] `[M2]` Daily snapshot job (scheduled) so boards are precomputed and historically browsable.

## Files touched

- New: `lib/discovery/{screener,checks,rank}.ts`, `lib/backtest/sources/discovery.ts`,
  `app/api/discovery/route.ts`, `app/components/Leaderboard*`, discovery page/section
- Edit: [`lib/coingecko/onchain.ts`](../../lib/coingecko/onchain.ts) (add megafilter/top-pools/token-info),
  [`app/page.tsx`](../../app/page.tsx) or a new `app/discover/` route

## Decisions

- **Top 5, survivor-adjusted ranking** (not paper gainers) — the whole point is honesty.
- **Checks are always shown with real numbers** — transparency is the feature, mirroring the
  reference recipe's decision log.
- **Discovery and backtest share one engine + cache** — no parallel code paths.
- **"Memecoin" scope** defaults to Solana launchpad/DEX tokens; keep it a configurable filter, not
  a hardcode.

## Open questions

1. ~~"Over 1000 traders" window~~ — **RESOLVED:** **24h** trader count per token
   (`transactions.h24.buyers + sellers`). No multi-day aggregation.
2. ~~"Not more than 7d/24h/2w/1m"~~ — **RESOLVED:** it's a **max token age** filter (via
   `pool_created_at`), not a performance lookback.
3. ~~Memecoin classification source~~ — **RESOLVED (V4):** token info exposes a
   **`launchpad_details`** field; use it as the memecoin/launchpad signal.

*(No open questions remain for this module — all resolved by product answers + the V4 probe.)*

## Acceptance criteria

- `GET /api/discovery?maxAge=7d` returns exactly the **top 5** qualified survivors (each ≤ 7d old)
  with a full check log and survivor-adjusted return each.
- Every listed coin provably passes all checks (age ≤ selected, survived, **24h traders > 1000**,
  OHLCV present, liquidity floor).
- "Backtest this" opens a backtest seeded with that coin, using the already-cached OHLCV.
- The today/week boards reproduce from a cached snapshot (same result on reload).
