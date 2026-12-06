# Module 03 — Simulation engine

> **Lead milestone:** M1 · **Status:** Planned
> Correctness is the whole value prop. This module is where "the numbers are right" is won.

## Current state

[`lib/backtest/simulate.ts`](../../lib/backtest/simulate.ts) replays one call over its post-alert
OHLCV: TP (full exit at +tpPct), SL, trailing stop, else unresolved at window end. Honesty layer
in [`fills.ts`](../../lib/backtest/fills.ts): per-side fee, constant-product `priceImpact` sized
against ~half the reserve, a `reserves ∝ price` exit-liquidity proxy, and a sellability ceiling
(≥90% impact ⇒ marked `rug`, recovers `rugRecoveryFactor`). Intrabar tie-break is conservative
(stop wins ties with TP).

### Known gaps

1. **Hour-candle intrabar fills are a coin flip.** When TP and SL both fall inside one hour, the
   engine always assumes stop-first. For fast Solana moves this systematically misreports.
2. **Entry filters never run.** `minLiquidityUsd`, `maxAgeHours`, `minHolders`, `maxTop10Pct`
   are in the ruleset and shown in the UI but are **not applied** — and the snapshot calls don't
   even satisfy the defaults (sample: 129 holders vs `minHolders` 800). Changing an entry filter
   changes nothing, which a judge will notice.
3. **Exit depth is a proxy**, not real data. `poolTrades()` exists but is unused.

## Target state

- Honest intrabar ordering from **minute candles** for the first N hours of each hold.
- Entry filters that **actually select** entries, with per-filter drop counts.
- Exit slippage grounded in **real pool trades**, with the proxy as fallback.

## Tasks

- [x] `[done 2026-12-05]` **Intrabar fills:** accept a stitched minute+hour series
      (from [02](../implemented/02-coingecko-client-cache.md)); resolve TP/SL ordering on the finest available
      candle. Keep stop-first only as the last-resort tie-break inside a single finest candle.
      **V1 confirmed this is essential** — hourly hi/lo spans orders of magnitude for these
      tokens, so TP-vs-SL ordering is genuinely unknowable from hour data. **V2 caveat:** minute
      candles are **trade-bucketed and gappy** for quiet/dead pools (a 13-day-dead pool returned
      7 candles with ~67-min gaps), so treat the minute series as **sparse, not contiguous** —
      iterate the candles present, don't assume one per minute. ([09](../implemented/09-testing-validation.md))
- [ ] `[M1]` **Apply entry rules:** evaluate liquidity/age/holders/top-10 at entry; a failing
      call is excluded from the traded universe and counted. (For `TokenListSource`, holders/top-10
      may be unavailable → treat as "unknown, not excluded" and label it.)
- [ ] `[M1]` **Per-filter funnel:** return `{ filter, dropped }[]` so the report can show a
      per-run survivorship funnel ([04](../implemented/04-report-analytics.md)).
- [ ] `[M1]` **Real exit depth:** use `exitDepth()` from `poolTrades()` for the sellability
      haircut; fall back to the `reserves ∝ price` proxy when trades are sparse. Document which
      was used per trade.
- [ ] `[M1]` Guard absurd inputs (negative pcts, zero trade size, maxHoldDays beyond history).
- [ ] `[M1]` Unit tests for every exit branch + fill math ([09](../implemented/09-testing-validation.md)).

## Files touched

- Edit: [`lib/backtest/simulate.ts`](../../lib/backtest/simulate.ts),
  [`lib/backtest/fills.ts`](../../lib/backtest/fills.ts),
  [`lib/backtest/types.ts`](../../lib/backtest/types.ts) (add funnel + depth-source fields)

## Decisions

- **Minute window length** configurable (default: first 24–48h of the hold), to bound fetch cost
  while covering the volatile early phase where TP/SL ordering actually matters.
- **Unknown entry metrics don't silently exclude** — for BYO tokens without holder data, label
  rather than drop, so results stay honest about what was and wasn't checked.
- Keep the **conservative bias** everywhere (stop-first at the finest granularity, haircut on
  thin exits) — it's the credibility posture judges reward.

## Acceptance criteria

- A call where TP precedes SL within an hour now exits take-profit (was stop-loss before).
- Tightening `minLiquidityUsd` measurably shrinks the traded universe and the funnel shows it.
- Exit slippage for a liquid pool is lower via real trades than the proxy, and documented per trade.
