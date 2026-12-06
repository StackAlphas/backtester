# Module 04 — Report & analytics

> **Lead milestone:** M1 · **Status:** Planned

## Current state

[`lib/backtest/report.ts`](../../lib/backtest/report.ts) aggregates trades into a
`BacktestReport`: win rate, median/mean realized, total PnL, max drawdown over the chronological
cumulative-PnL curve, avg fee/slippage, and the headline **survivorship delta**
(`meanPaperPeak − meanRealizedMultiple`) plus `unsellableWinners`. Solid, single-run only.

### Gaps for a real tool

- **One point, no robustness view.** A single TP/SL setting invites curve-fitting. A real
  backtester shows whether results hold across a *region* of parameters.
- **No funnel.** With entry filters now real ([03](../implemented/03-simulation-engine.md)), the report should
  show how many candidates each filter removed — a per-run survivorship story.
- **No distribution detail** beyond mean/median (no percentiles, no histogram data).

## Target state

- **Parameter sweep:** a grid over TP/SL/trail returning a surface of outcomes, surfacing a
  robust region rather than one overfit peak. The credibility centerpiece.
- **Survivorship funnel** in the report payload.
- Richer **distribution stats** for the UI (percentiles, bucketed histogram) without bloating
  the per-trade array.

## Tasks

- [ ] `[M1]` `sweep(rules, grid)` in `lib/backtest/sweep.ts`: run the engine across a parameter
      grid (reusing the cache so it's cheap), return `{ params, winRate, medianRealized,
      totalPnl, survivorshipDelta }[]` for a heatmap.
- [ ] `[M1]` Extend `buildReport` to carry the per-filter `funnel` from the engine.
- [ ] `[M1]` Add `percentiles` (p10/p25/p50/p75/p90 realized) + histogram buckets to the report.
- [ ] `[M1]` Keep single-run report backward-compatible (sweep is additive).
- [ ] `[M2]` A/B diff: given two reports, compute metric deltas for the compare view
      ([06](../implemented/06-frontend-ui.md)).

## Files touched

- New: `lib/backtest/sweep.ts`
- Edit: [`lib/backtest/report.ts`](../../lib/backtest/report.ts),
  [`lib/backtest/types.ts`](../../lib/backtest/types.ts)

## Decisions

- **Sweep bounds + step are user-set** but capped (e.g. ≤5×5 grid in M1) to bound cost; the
  OHLCV cache makes re-running across the grid nearly free after the first pass.
- Report payload stays **one JSON object**; sweep and histogram are optional fields so the
  export/permalink format ([05](../implemented/05-api-layer.md)) doesn't fork.

## Acceptance criteria

- Sweep over a 3×3 TP/SL grid returns 9 cells and hits Coingecko **zero** extra times when the
  windows are already cached.
- The funnel sums correctly: `candidates = traded + Σ dropped-per-filter + no-data`.
- Percentiles agree with the existing median on single runs (regression guard).
