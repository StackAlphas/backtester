# Module 02 — Coingecko client & cache

> **Lead milestone:** M0 · **Status:** Planned

## Current state

[`lib/coingecko/onchain.ts`](../../lib/coingecko/onchain.ts) is a solid server-only client:
`x-cg-pro-api-key` auth, retry/backoff on 429/5xx, 404→null. It exposes `ping()`, `ohlcv()`,
`poolTrades()`, and `poolsForToken()`.

Caching is **in-memory only** — a `Map` in [universe.ts](../../lib/backtest/universe.ts) that is
cold on every serverless invocation. So every page load re-fetches OHLCV for every call. That is
the cost driver and the latency driver, and it won't survive multiple users.

`poolTrades()` is **written but never called** — the real sell-side depth signal is dead code.

## Target state

- A **persisted OHLCV cache** so repeated runs are instant and cheap, and we stay inside rate
  limits. Keyed by `pool + timeframe + aggregate + window`. Backed by Neon/Postgres
  (see [07](../implemented/07-persistence-data-model.md)); optional KV hot layer later.
- **Entry-price integrity check** as a first-class client helper (fixes the `priceAtAlert` ≈ 14×
  `priceUsd` smell; see [09](../implemented/09-testing-validation.md)).
- **Minute-timeframe** fetching wired for intrabar fills ([03](../implemented/03-simulation-engine.md)).
- `poolTrades()` **actually used** for exit-side depth ([03](../implemented/03-simulation-engine.md)).

## Tasks

- [x] `[done 2026-12-05]` **In-process response cache** on the client (`getJson` TTL layer):
      per-endpoint TTLs — live feeds 45s, token info 5m, pools 60s, trades 30s, OHLCV touching
      ~now 60s, **historical OHLCV immutable (session-long)**. Measured discovery **cold 2.43s →
      warm 15ms**, still realtime. **Remaining:** swap the in-process `Map` for a durable
      Neon/KV store so the cache survives serverless cold starts and is shared across instances.
- [ ] `[M0]` `resolveEntry(pool, ts)` helper: return the candle at/around `ts` plus a
      reconciliation flag vs any claimed price. **Validate against the candle hi/lo _band_, not
      the close** — V1 ([09](../implemented/09-testing-validation.md)) found hourly closes can be orders of
      magnitude off the alert price in volatile memecoin hours. Used by `TokenListSource`.
- [ ] `[M0]` Centralize concurrency + rate-limit budget (today `mapPool(..., 5)` lives in
      universe.ts); make it a shared limiter so multi-token runs respect the key's RPM.
      **V3 confirmed** no `x-ratelimit-*` headers are returned → **self-limit**; target ≤ ~8
      req/s sustained (Analyst = 500 RPM), bursts to ~12 concurrent are fine. `concurrency: 5`
      is already safe. ([09](../implemented/09-testing-validation.md))
- [ ] `[M1]` Add minute/second OHLCV fetch paths and a helper that stitches
      minute-for-first-N-hours + hour-after into one series.
- [ ] `[M1]` Use `poolTrades()` to estimate real exit depth; expose
      `exitDepth(pool, window)`.
- [x] `[done 2026-12-05]` Added client methods for the **discovery leaderboard** ([10](../implemented/10-discovery-leaderboard.md)),
      fields **confirmed in V4** ([09](../implemented/09-testing-validation.md)):
      `megafilterPools({ networks:'solana', reserve_in_usd_min, sort })` →
      **`/onchain/pools/megafilter?networks=solana`** (not the `/networks/.../pools/megafilter`
      form — that's 404); `trendingPools()` fallback; `tokenInfo(mint)` returning
      `holders.count`, `holders.distribution_percentage.top_10`, `is_honeypot`, `freeze_authority`,
      `mint_authority`, `gt_score`, `launchpad_details`; and pool-attribute parsing for
      **`transactions.h24.unique_traders`**, `price_change_percentage`, `reserve_in_usd`,
      `volume_usd`, `pool_created_at`.
- [ ] `[M1 exceed]` Optional **WebSocket live prices** on the discovery leaderboard (Analyst-plan
      exclusive) so survivor cards tick live — a visible "Coingecko at work" flex for judging
      ([13](../ongoing/13-submission-and-judging.md)). Graceful fallback to REST polling.
- [ ] `[M2]` Optional: accept a **user-supplied Coingecko key** per request (BYO-key) to spread
      cost for heavy users; never log or persist it.

## Files touched

- Edit: [`lib/coingecko/onchain.ts`](../../lib/coingecko/onchain.ts)
- New: `lib/coingecko/cache.ts` (Postgres-backed), `lib/coingecko/entry.ts`

## Decisions

- **Cache store = Neon/Postgres** (already in the stack). One table `ohlcv_cache` keyed by
  `(pool, timeframe, aggregate, window_start, window_end)`, value = candle array (jsonb) +
  fetched_at. → [07](../implemented/07-persistence-data-model.md)
- **Key stays server-only.** Never `NEXT_PUBLIC_`, never shipped to the browser (already true;
  keep it true through the cache/BYO-key work).
- Historical windows are **immutable** → cache indefinitely; only the live tail is re-fetched.

## Acceptance criteria

- Re-running the same universe + window hits Coingecko **zero** times on the second run.
- Minute+hour stitched series returns monotonic, gap-aware candles for a live and a dead pool.
- `resolveEntry` flags the known snapshot price discrepancy on the sample call.
