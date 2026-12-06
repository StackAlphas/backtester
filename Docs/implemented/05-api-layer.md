# Module 05 — API layer

> **Lead milestone:** M0 · **Status:** Planned

## Current state

[`app/api/backtest/route.ts`](../../app/api/backtest/route.ts) has GET + POST that parse a numeric
rule set and a `limit`, call `runBacktest`, and return the full report as JSON. `maxDuration =
300`. Synchronous; one request = one full fan-out.

### Gaps

- **No universe input** — the route only knows the built-in snapshot.
- **No export or permalink** — results aren't downloadable or shareable.
- **Big runs will time out.** Vercel caps function duration; a 50-token minute-resolution run
  can exceed it. No progress, no streaming, no background execution.

## Target state

- Routes accept a **universe spec** (snapshot | token-list) alongside rules.
- **Export** (CSV/JSON) and **permalink** (rules + universe encoded in the URL).
- **Streamed/background** execution for large runs with progress.

## Tasks

- [x] `[done 2026-12-05]` Request schema extended: `{ universe:{kind,items?,basis?}, rules, limit }`,
      built via shared `buildSource` ([01](../implemented/01-universe-sources.md)); `GET ?mint=…&basis=…` shortcut too.
- [x] `[done 2026-12-05]` **Export** — client-side CSV + JSON download of the report (no round-trip).
- [x] `[done 2026-12-05]` **Permalink** — rules + universe encoded in the query string; the page
      rehydrates and auto-runs on load. A short `/r/<id>` saved run still waits on [07](../implemented/07-persistence-data-model.md).
- [x] `[done 2026-12-05]` **Sweep route** `POST /api/sweep` for the TP×SL grid ([04](04-report-analytics.md)).
- [ ] `[M0]` Strict input validation (reject absurd params, cap token list, cap limit).
- [ ] `[M1]` **Streaming run:** `POST /api/backtest/stream` emitting per-call progress
      (SSE or chunked) so the UI shows a live funnel/bar; fall back to sync for small runs.
- [x] `[done]` Sweep route for the parameter grid → implemented as `POST /api/sweep` ([04](04-report-analytics.md)).
- [ ] `[M2]` Auth-gate saved-run writes to the signed-in wallet ([08](../implemented/08-auth-solana-wallet.md)).

## Files touched

- Edit: [`app/api/backtest/route.ts`](../../app/api/backtest/route.ts)
- New: `app/api/backtest/export/route.ts`, `app/api/backtest/stream/route.ts`,
  `app/api/backtest/sweep/route.ts`, `app/r/[id]/` (saved-run view),
  `app/api/events/route.ts` (session activity ingestion — [11](../implemented/11-sessions-activity-tracking.md))

> **Next.js 16 note:** per [AGENTS.md](../../AGENTS.md), confirm route handler / streaming
> conventions against `node_modules/next/dist/docs/` before writing — APIs may differ from prior
> versions.

## Decisions

- **M0 stays synchronous** behind a universe cap (≤50 tokens) to ship fast; streaming lands in M1
  when minute-resolution fetches make runs long.
- **Permalink = stateless first** (encode in URL), **saved runs = stateful** once persistence and
  auth exist — two tiers, same payload shape.

## Acceptance criteria

- A POST with a token-list universe returns a correct report.
- The export endpoint yields a CSV that opens cleanly with one row per trade.
- A permalink reproduces an identical run on a fresh browser with no saved state.
