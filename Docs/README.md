# Stack Alpha Backtester — Product Plan

> **Status:** Planned · **Last updated:** 2026-12-05
> **Direction (decided):** Self-serve backtester · **Horizon:** Real product, hackathon as a checkpoint

This folder holds the module-by-module plan for turning the Stack Alpha Backtester from a
single-strategy hackathon demo into a **self-serve, survivorship-bias-free backtester that
anyone can run on their own Solana tokens**.

Each file plans one module: its current state, target state, tasks (tagged by milestone),
files touched, decisions, and acceptance criteria. Nothing here changes code — it's the plan.

---

## What we're building

A stranger pastes their own Solana token mints / pool addresses (or a watchlist), picks exit
rules, and gets an **honest backtest over real pool history — including pools that have since
died, which Coingecko retains** — with fees, slippage, and a sellability haircut charged
against real liquidity. Shareable, saved, and defensible.

**The product loop.** On top of the backtester sits a **discovery leaderboard** ([10](implemented/10-discovery-leaderboard.md)):
the **top 5 Solana memecoins that actually survived** (sellable, **>1000 traders in 24h**, OHLCV
present) within a chosen **max token age** (24h / 7d / 2w / 1m), ranked by *survivor-adjusted*
performance, each shown with the checks that qualified it. One click backtests your rules on any of them:

```
DISCOVER top survivors  →  BACKTEST your rules on them  →  SHARE / SAVE the result
```

The **core engine is already strong** (bias-free universe, honest fills, sellability haircut,
conservative intrabar tie-break) — that's the moat. The work is making it *usable by other
people* and making the numbers *bulletproof*.

## Architecture (as built)

Single Next.js app: UI in `app/`, data APIs as Next route handlers in `app/api/*`, engine in `lib/`
(framework-neutral). One `npm run dev` runs everything — simplest for a judge to clone and run. The
Coingecko key is server-only env (never `NEXT_PUBLIC_`, never in the client bundle). Wallet auth is
address-based. (A standalone Express backend was prototyped and then folded back in — judged as
overkill for the hackathon's "run from README" bar; `lib/` stays framework-neutral so it can be
re-split for a larger deployment.)

## Realtime-first (core principle)

The product operates on **live Coingecko data in realtime** — discovery pulls current pools and
backtests resolve prices/history live. The committed 372-call snapshot is **a demo/proof universe
only**, never the product's center. Every primary path (discovery leaderboard, backtest) must work
on tokens fetched live, not hardcoded. Build and prioritize the **live sources** first; the
snapshot source exists so the app runs with zero setup for a demo.

## The keystone: `UniverseSource`

Everything hinges on one abstraction. Today [`recordedCalls()`](../lib/backtest/universe.ts)
is the only source of trades and it reads a private Postgres snapshot. We introduce:

```
UniverseSource  →  produces CallInput[]   (the engine already consumes CallInput)
├─ RecordedSnapshotSource   the built-in 372 calls (proof + instant demo)
├─ TokenListSource          user-pasted mints/pools (the self-serve unlock)
└─ WalletSwapsSource        a connected wallet's real swaps (M2)
```

The simulation engine does not change — only where calls come from does. See
[01-universe-sources.md](implemented/01-universe-sources.md).

---

## Milestones

| Milestone | Theme | Outcome |
|---|---|---|
| **M0** | Self-serve MVP (hackathon checkpoint, ~10 days) | A stranger backtests their own tokens; results export + share |
| **M1** | Defensibly-right numbers **+ discovery** | Intrabar fills, real entry filters, real-depth slippage, parameter sweep, tests, **top-survivor leaderboard** |
| **M2** | Solana integration + product shell | Sign-in with Solana, wallet execution-quality report, saved runs, A/B, Blinks, scheduled daily boards |

Each module file tags its tasks with `[M0]` / `[M1]` / `[M2]`.

### 🏆 Hackathon submission cut (the deadline-driven slice)

Because this enters the **Long Tail — Trading** track, [13](ongoing/13-submission-and-judging.md) defines a
focused **"hackathon cut"** that spans M0+M1 and hits **every** judging axis end-to-end: self-serve
backtest + honest engine (track lens) · discovery survivors (usefulness) · deep/exclusive Coingecko
use · Sign-in with Solana + a share **Blink** (Solana) · the **Reality Check** reveal + share cards
(design/demo) · live URL + README + tests (execution). **Module 11 (sessions/IP/geo) is explicitly
out of the cut** — it's longer-runway and a demo liability. See the **judging scorecard** and
**3-minute demo script** in [13](ongoing/13-submission-and-judging.md).

---

## Module index — by status (as of 2026-12-05)

Docs are filed in `implemented/`, `ongoing/`, and `planned/` folders by build state.

### ✅ Implemented — core built & verified (production build passes, 21/21 tests)
| # | Module | What's working |
|---|---|---|
| 01 | [Universe sources](implemented/01-universe-sources.md) | `UniverseSource` seam; `RecordedSnapshotSource` (demo) + live `TokenListSource`; engine source-agnostic. |
| 02 | [Coingecko client & cache](implemented/02-coingecko-client-cache.md) | All live methods + **in-process TTL cache** (cold 2.4s→warm 15ms). *Enhancement later: durable Neon/KV.* |
| 03 | [Simulation engine](implemented/03-simulation-engine.md) | Minute intrabar fills, E1 volume-based sellability, **entry-rule selection**. |
| 04 | [Report & analytics](implemented/04-report-analytics.md) | **TP×SL sweep heatmap, realized percentiles, survivorship funnel**. |
| 05 | [API layer](implemented/05-api-layer.md) | Next route handlers: backtest, discovery, sweep, trade-path, auth/solana, wallet/execution, og. Export/permalink client-side. *Enhancement: streaming, `/r/<id>`.* |
| 06 | [Frontend / UI](implemented/06-frontend-ui.md) | Discovery, Reality Check + Score, sweep heatmap, trade-replay drill-down, distribution, wallet panel, export/share, Play/Pro, Coingecko theme. |
| 08 | [Auth & Solana wallet](implemented/08-auth-solana-wallet.md) | **Sign-in with Solana** (Ed25519, dependency-free) + **wallet execution-quality report**. *Stretch: Blink.* |
| 09 | [Testing & validation](implemented/09-testing-validation.md) | Vitest + 17 tests; V1–V5 probes; **E1 fixed**; findings E1/E2 logged. |
| 10 | [Discovery leaderboard](implemented/10-discovery-leaderboard.md) | Live screener + `/api/discovery` + UI board with check log, realtime. |
| 11 | [Sessions & activity tracking](implemented/11-sessions-activity-tracking.md) | **Consent-first session capture: full IP + precise geo (browser prompt), activity events — encrypted at rest (AES-GCM), file-backed, internal view `ADMIN_TOKEN`-gated.** |
| 12 | [UX & delight](implemented/12-ux-and-delight.md) | Play/Pro, Reality Score, Reality Check reveal, single-trade replay, **shareable OG result card**. |
| 07 | [Persistence & data model](implemented/07-persistence-data-model.md) | **Durable Neon Postgres** (serverless driver) for sessions, events, and saved-run snapshots `/r/<id>` — schema auto-created, sensitive fields encrypted at rest; existing `.data/` migrated in. |

### 🚧 Ongoing — only external tasks remain
| # | Module | Built so far / next |
|---|---|---|
| 13 | [Submission & judging readiness](ongoing/13-submission-and-judging.md) | **README, passing build, [SUBMISSION.md](../SUBMISSION.md) write-up** done. **Next (your tasks only): demo video, live deploy, screenshots.** |

*(All 13 modules are implemented; `planned/` is empty and `ongoing/` holds only the user's external submission tasks.)*

---

## Cross-cutting decisions (locked)

- **Persistence:** reuse **Neon/Postgres** (already in the stack) for saved runs + OHLCV cache.
  Add a hot KV layer only if needed later. → [07](implemented/07-persistence-data-model.md)
- **Hosting/limits:** Vercel function timeout caps big universes. M0 stays synchronous with a
  universe cap (≤50 tokens); M1 moves large runs to **streamed/background** execution. → [05](implemented/05-api-layer.md)
- **Auth:** **Sign-in with Solana** (wallet signature), not email — fits the product and feeds
  the wallet execution report. → [08](implemented/08-auth-solana-wallet.md)
- **Coingecko cost:** per-run fan-out is the cost driver; the **persisted cache** is what makes
  multi-user affordable. Allow user-supplied keys later. → [02](implemented/02-coingecko-client-cache.md)
- **Sessions capture sensitive PII (full IP + precise geolocation):** decided to capture the
  **full IP** (server-side) and **precise browser lat/lng** (permission prompt), coarse edge geo as
  denial fallback. Because this is the high-sensitivity combination: **explicit consent, encryption
  at rest, access-controlled/audited reads, and a defined retention window** are part of the build,
  not afterthoughts. → [11](implemented/11-sessions-activity-tracking.md)

## Validation — ✅ all three probed live 2026-12-05 (details in [09](implemented/09-testing-validation.md))

1. **Entry-price integrity — RESOLVED (assumption flipped).** `priceAtAlert` is reliable (18/18
   within the real candle hi/lo band at alert time); `priceUsd` is the junk field, and the engine
   doesn't use it. New finding: hourly candles span orders of magnitude intrabar → minute fills
   are a must.
2. **Dead-pool minute history — CONFIRMED.** Dead pools return minute candles (true 1-min
   granularity on active windows), but series are sparse/gappy for quiet pools — treat as sparse.
3. **Rate-limit headroom — MEASURED.** 12 concurrent = all 200, ~16.7 req/s burst, no 429s. No
   rate-limit headers exposed → self-limit at ≤ ~8 req/s sustained (500 RPM Analyst).
