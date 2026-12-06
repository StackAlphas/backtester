# Module 06 — Frontend / UI

> **Lead milestone:** M0 · **Status:** Planned

## Current state

[`app/page.tsx`](../../app/page.tsx) is a single client component: rule-set inputs, a "calls to
run" cap, KPI cards, an SVG paper-vs-realized scatter, and a trade table. Styling is an inline
CSS string using a dark palette. It auto-runs the snapshot on load. Clean and readable, but it's
one screen welded to the built-in universe.

### Gaps

- **No way to bring your own universe** — the defining feature has no UI.
- **No export/share affordance.**
- **No drill-down** into a single trade's price path, no sweep view, no A/B compare.
- One giant component; will not scale to the above.

## Target state

- A **universe picker**: "Built-in demo (372 calls)" vs "Paste your tokens" (mints/pool
  addresses + entry basis), feeding the new API shape ([05](../implemented/05-api-layer.md)).
- **Export + Share** buttons (CSV/JSON download; copy permalink).
- **Per-trade drill-down**: price path with entry/exit markers.
- **Parameter-sweep heatmap** ([04](../implemented/04-report-analytics.md)) and **A/B compare** (M2).
- Componentized structure so these don't bloat one file.

## Tasks

- [ ] `[M0]` Extract components: `UniversePicker`, `RuleControls`, `KpiRow`, `Scatter`,
      `TradeTable` from the monolith into `app/components/`.
- [ ] `[M0]` `UniversePicker`: toggle built-in vs paste; validated textarea for addresses; entry
      basis selector (earliest / at-date / N-days-ago).
- [ ] `[M0]` Export + Share buttons wired to the export/permalink endpoints.
- [ ] `[M1]` **Play ⇄ Pro/clean mode toggle** (user's choice, persisted) in a visible spot —
      Play = animated/gamified, Pro/clean = dense tables + export, numbers-first. Changes only
      presentation, never values; honors `prefers-reduced-motion`; carried in the permalink. See
      [12](../implemented/12-ux-and-delight.md).
- [ ] `[M0]` Surface **entry-integrity flags** and the **data-provenance footer** per run.
- [ ] `[M1]` **Discovery leaderboard** ([10](../implemented/10-discovery-leaderboard.md)): two default boards
      (*today* / *this week*) + a window selector (24h/7d/2w/1m); **top-5 survivor cards**, each
      with a **check log** (✓/✗ + real numbers: traders, liquidity, survived, OHLCV) and a
      **"Backtest this"** button that seeds a run.
- [ ] `[M1]` Live progress bar + funnel for streamed runs ([05](../implemented/05-api-layer.md)).
- [ ] `[M1]` Sweep heatmap panel.
- [ ] `[M1]` Trade drill-down modal (price path from cached OHLCV, entry/exit/TP/SL lines).
- [ ] `[M2]` Wallet connect button + A/B compare view.

## Files touched

- Edit: [`app/page.tsx`](../../app/page.tsx) (becomes a thin composition)
- New: `app/components/*`, possibly a small chart helper

## Decisions

- **Keep it dependency-light:** the existing hand-rolled SVG charts are fine and on-brand; add a
  charting lib only if the drill-down/heatmap genuinely needs it.
- Follow the **dataviz skill** conventions when building the sweep heatmap and any new chart
  (palette, legend, accessible labels).
- Preserve the **"assumptions shown next to results"** posture — it's the track's lens and
  already a strength of the current UI.

## Acceptance criteria

- A user can paste a token mint, run, and see a correct report without touching code.
- Export downloads a CSV; Share copies a permalink that reproduces the run.
- The page is composed from components, each independently readable.
