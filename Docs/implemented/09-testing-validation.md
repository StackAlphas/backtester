# Module 09 — Testing & validation

> **Lead milestone:** M1 (tests) + do the probes **now** · **Status:** Planned
> The math is the product. Right now there are zero tests and two unverified assumptions.

## Current state

- **No test suite.** The fill/exit math — the entire value proposition — has no safety net.
- **Two load-bearing assumptions are unverified** (see below).

## Validate early (cheap, do before building on them)

### V1 — Entry-price integrity
The snapshot's first call shows `priceAtAlert` (0.0132) ≈ **14×** `priceUsd` (0.00091). If
recorded entry prices are unreliable, **every realized multiple is wrong**. Probe: for a sample of
snapshot calls, pull the Coingecko candle at `alertedAt` and compare to `priceAtAlert`. Decide
whether to trust, correct, or replace recorded entry prices. Feeds the integrity check in
[02](../implemented/02-coingecko-client-cache.md).

### V2 — Dead-pool fine-grained history
The thesis assumes Coingecko retains **minute/second** candles for pools that have since died, not
just hourly. Intrabar fills ([03](../implemented/03-simulation-engine.md)) depend on this. Probe: take a
known-dead pool from the snapshot and request minute OHLCV around its active window; confirm depth
and granularity.

### V3 — Rate-limit headroom
Confirm the Analyst key's RPM survives concurrent multi-token runs at the intended concurrency, so
the cache + limiter ([02](../implemented/02-coingecko-client-cache.md)) are sized right.

### V4 — Discovery feasibility (for [10](../implemented/10-discovery-leaderboard.md))
Before building the leaderboard, confirm the data actually exists:
- **Megafilter:** exact path + supported filter params (liquidity, volume, txns, network=solana)
  and page size; else fall back to trending/top pools.
- **Trader count (24h):** does a pool expose `transactions.h24.{buyers,sellers}`? (Confirmed design:
  **24h buyers+sellers**, single bucket — no multi-day aggregation.)
- **Token age:** is `pool_created_at` present/reliable for the **max-age** filter?
- **Holder count:** `tokens/{mint}/info.holders` present and populated for live memecoins? (optional)
- **Board performance:** `price_change_percentage.h24` available, and daily OHLCV sufficient for the
  7d board return?
- **Survivor signal:** can current `reserve_in_usd` + recent `trades` reliably separate a live,
  sellable pool from a rugged one?

## Tasks

- [x] `[done 2026-12-05]` Run V1, V2, V3 against live Coingecko; findings recorded below.
- [ ] `[next]` Run **V4** (discovery feasibility) before Module 10 build; record findings below.
- [ ] `[M1]` Unit tests for [`simulate.ts`](../../lib/backtest/simulate.ts): every exit branch
      (TP, SL, trailing, rug/unsellable, unresolved), intrabar ordering, and the stop-first
      tie-break.
- [ ] `[M1]` Unit tests for [`fills.ts`](../../lib/backtest/fills.ts): `priceImpact`,
      `sideCost`, `exitLiquidity` edge cases (zero/near-zero liquidity, huge trades).
- [ ] `[M1]` Tests for [`report.ts`](../../lib/backtest/report.ts): drawdown curve, survivorship
      delta, funnel sums, percentiles vs median.
- [ ] `[M1]` A golden-file regression test: snapshot universe + default rules must produce a
      stable report (guards every refactor in [01](../implemented/01-universe-sources.md)).
- [ ] `[M1]` Pick a runner (Vitest) and wire a `test` script into
      [`package.json`](../../package.json).

## Decisions

- **Vitest** for speed and TS-native config; no heavy harness.
- **Deterministic tests only** — feed the engine fixed candle arrays; never hit the network in
  unit tests (network behaviour is covered by the one-off probes above).
- The **golden snapshot test is the guardrail** for the whole `UniverseSource` refactor — write
  it first.

## Findings log

> Probes run live against Coingecko on **2026-12-05** (script: throwaway `probe.cjs`, 18+4+12
> requests, read-only). Raw results summarized below.

### V1 (entry-price integrity) — ✅ RESOLVED, assumption flipped (good news)
`priceAtAlert` is **reliable**. On 18/18 sampled calls it falls inside the Coingecko candle
hi/lo range at alert time (ratio vs candle mostly ~0.6–1.3). The engine already uses
`priceAtAlert`, so **entry prices are sound — no correction needed.**

The `priceAtAlert` ≈ 14× `priceUsd` smell was a **red herring**: `priceUsd` is the junk/stale
field (ratios of 14×, 5,868×, even 617,589× vs the real candle), **not** `priceAtAlert`. The
engine never reads `priceUsd`, so this doesn't affect results.

**New finding — hour candles have extreme intrabar ranges.** Several alerts sat in an hour whose
hi/lo spanned *orders of magnitude* (e.g. WhatUp: close 1.7e-9 but hi 0.005; ONE: 600× close-to-
alert). Implication: comparing an entry to the candle **close** is meaningless for these tokens,
and TP/SL ordering inside one hour is unknowable from hourly data. This **hard-confirms the need
for minute-resolution intrabar fills** ([03](../implemented/03-simulation-engine.md)). Design note: the entry
integrity check should validate against the **candle hi/lo band**, not the close.

### V2 (dead-pool fine-grained history) — ✅ CONFIRMED (with a caveat)
Dead pools (dead 2–13 days) **do return minute candles** — 4/4 sampled. Two active-at-the-time
pools returned true **1-minute granularity** (median gap exactly 60s, 200 and 80 candles). But
sparsity scales with activity/age: a 13-day-dead, low-activity pool returned only 7 gappy minute
candles (median gap ~67 min). **Takeaway:** the retention thesis holds (fine-grained history
survives for dead pools), but minute series are **trade-bucketed and gappy** for quiet/very-dead
pools — the engine must treat minute candles as sparse, not contiguous ([03](../implemented/03-simulation-engine.md)).

### V3 (rate-limit headroom) — ✅ MEASURED
12 concurrent OHLCV requests → **12/12 200 OK, 720 ms, ~16.7 req/s burst**, no 429s. **No
`x-ratelimit-*` headers are exposed**, so we can't read remaining budget — the client must
**self-limit**. Analyst plan is 500 RPM (~8.3 req/s sustained); current `concurrency: 5` is safe.
**Decision:** shared limiter targets ≤ ~8 req/s sustained; bursts to ~12 concurrent are fine
([02](../implemented/02-coingecko-client-cache.md)).

### V4 (discovery feasibility) — ✅ CONFIRMED, with upgrades (probed 2026-12-05)

Everything Module 10 needs exists, and two fields are **better than planned**:

- **Candidate feed:** `GET /onchain/networks/solana/trending_pools` → 200, 20 pools, with full
  attributes. `/onchain/networks/solana/pools` (top) also works.
- **Megafilter (exclusive) — path confirmed:** `GET /onchain/pools/megafilter?networks=solana`
  (200). The `/onchain/networks/solana/pools/megafilter` variant is **404** (wrong path). It
  accepts filters/sort, verified: `reserve_in_usd_min=10000`, `sort=h24_volume_usd_desc`. This is
  the server-side candidate filter for discovery.
- **Traders — UPGRADE:** pool `transactions` exposes a **native `unique_traders`** field per bucket
  (m5/m15/m30/h1/h6/**h24**), e.g. `h24.unique_traders = 17,678`. **Use `transactions.h24.unique_traders`
  directly** instead of summing buyers+sellers (which over-counts). Cleaner and more accurate.
- **Token age — confirmed:** `pool_created_at` present on 10/10 trending pools → the max-age filter
  is reliable.
- **Price change — confirmed:** `price_change_percentage` buckets `{m5,m15,m30,h1,h6,h24}` present
  (h24 used for the *today* board; 7d from daily OHLCV).
- **Holders + survival signals — UPGRADE:** `tokens/{mint}/info` returns far more than a count:
  `holders.count`, `holders.distribution_percentage.top_10`, **`is_honeypot`**, `mint_authority`,
  `freeze_authority`, `gt_score`, `gt_verified`, `developer_holding_percentage`, and
  **`launchpad_details`**. These make the "survived / not-a-rug" check **much stronger than
  liquidity+sellable alone**, and `launchpad_details` gives a real **memecoin classification**
  signal (resolves Module 10 open question #3).

**Net:** Module 10 is fully buildable on confirmed fields. Switch the trader check to native
`unique_traders`, use the confirmed megafilter path, and fold `is_honeypot` / authorities /
`gt_score` / top-10 into the survival checks.

## Engine findings (from unit tests)

### E1 — `rug` / unsellable branch is unreachable (2026-12-05) ⚠️
Unit tests proved that with `exitLiquidity = entryLiq × (exitPrice/entryPrice)`, exit price-impact
can **never** reach the 90% sellability ceiling: entry slippage caps the bought position at ~half
the pool, and both `exitVal` and `exLiq` scale with price, so the ratio is bounded ≤ 0.5. Result:
`sellable` is always true, **`unsellableWinners` is always 0, and `rug` never fires** — a headline
metric is currently inert. A `test/simulate.test.ts` case locks this (asserts a ~97% collapse is
still "sellable") so the fix visibly flips it. **Fix:** ground exit depth in **real pool trades**
([03](../implemented/03-simulation-engine.md)) rather than the price-proportional proxy — and realtime data makes
this cleaner.

### E2 — Vitest config must stay import-free (2026-12-05)
`vitest.config.ts` must **not** use `node:` imports (`node:url`, `node:path`, `fileURLToPath`).
Under Vite 8 those break the rolldown config bundler *silently*, leaving the runner without a
config so **every `describe()` throws `Cannot read properties of undefined (reading 'config')`**
and 0 tests collect. Fix: aliases via `import.meta.dirname` only. (A concurrent Turbopack dev
server watching `node_modules` can also corrupt the npm tree — reinstall clean if `npm` throws
`edgesOut`.)

## Acceptance criteria

- V1–V3 resolved with a recorded decision each.
- Exit/fill/report math covered by deterministic unit tests; `npm test` is green.
- The golden snapshot report is locked before the universe refactor begins.
