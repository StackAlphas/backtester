# Module 01 — Universe sources

> **Lead milestone:** M0 · **Status:** Planned
> **The keystone of the whole self-serve pivot.**

## Current state

[`lib/backtest/universe.ts`](../../lib/backtest/universe.ts) hard-codes a single source:
`recordedCalls()` reads `data/recorded-calls.json` (a one-time export of a private Neon DB),
filters to calls that have a pool + alert time + entry price, and maps them to `CallInput`.
`runBacktest()` is welded to that one source. A stranger cannot test their own tokens.

The engine itself is already clean: [`simulateCall()`](../../lib/backtest/simulate.ts) consumes
a source-agnostic `CallInput` (`id, symbol, tokenAddress, poolAddress, entryTs, entryPrice,
entryLiquidityUsd`). So the universe is the only thing that needs to generalize.

## Target state

A `UniverseSource` interface that yields `CallInput[]`, with pluggable implementations. The
engine and report are untouched.

```ts
interface UniverseSource {
  id: string;                       // 'snapshot' | 'token-list' | 'wallet'
  describe(): UniverseMeta;         // counts + provenance for the report footer
  calls(opts): Promise<CallInput[]>;
}
```

### Implementations

- **`RecordedSnapshotSource`** `[M0]` — today's logic, extracted behind the interface. Stays as
  the built-in "run it instantly" demo and your bias-free proof story. No behaviour change.
- **`TokenListSource`** `[M0]` — the unlock. Input: a list of token mints and/or pool addresses
  plus an **entry basis**. For each item:
  1. If a pool is given, use it; else resolve the canonical pool via `poolsForToken()`
     (already implemented in [onchain.ts](../../lib/coingecko/onchain.ts)).
  2. Resolve `entryTs` from the entry basis (earliest available history / a chosen timestamp /
     N-days-ago).
  3. Resolve `entryPrice` and `entryLiquidityUsd` from the Coingecko candle at `entryTs`
     (**not** a recorded field — this source has no snapshot). See the integrity check in
     [02](../implemented/02-coingecko-client-cache.md) and [09](../implemented/09-testing-validation.md).
- **`DiscoverySource`** `[M1]` — coins surfaced by the top-survivor leaderboard flow straight into
  a backtest (the "Backtest this" action). A thin adapter over the screener's output. See
  [10](../implemented/10-discovery-leaderboard.md).
- **`WalletSwapsSource`** `[M2]` — a connected wallet's real swaps become the universe; entry =
  the actual fill. Powers the execution-quality report. See [08](../implemented/08-auth-solana-wallet.md).

### Entry basis (TokenListSource)

| Basis | Meaning |
|---|---|
| `earliest` | First candle Coingecko has for the pool (full-history test) |
| `at:<ts>` | A user-chosen entry time |
| `ago:<days>` | N days before now |

## Tasks

- [ ] `[M0]` Define `UniverseSource` + `UniverseMeta` in `lib/backtest/sources/types.ts`.
- [ ] `[M0]` Extract current logic into `lib/backtest/sources/recorded-snapshot.ts`.
- [ ] `[M0]` Implement `lib/backtest/sources/token-list.ts` (pool resolution + entry resolution).
- [ ] `[M0]` Rework `runBacktest()` to accept a `UniverseSource` instead of calling
      `recordedCalls()` directly; keep snapshot as the default.
- [ ] `[M0]` Input validation: cap list size (≤50 for M0), dedupe, reject malformed addresses.
- [ ] `[M1]` `lib/backtest/sources/discovery.ts` (adapter over [10](../implemented/10-discovery-leaderboard.md)).
- [ ] `[M2]` `lib/backtest/sources/wallet-swaps.ts`.

## Files touched

- New: `lib/backtest/sources/{types,recorded-snapshot,token-list,wallet-swaps}.ts`
- Edit: [`lib/backtest/universe.ts`](../../lib/backtest/universe.ts) (becomes a thin orchestrator)

## Decisions

- **Address input** accepts both token mints and pool addresses; pool wins if both resolve.
- **Entry resolution lives in the source**, not the engine — keeps `simulateCall` pure.
- Snapshot source **stays shipped** — it's proof the tool works and a zero-config demo.

## Acceptance criteria

- `runBacktest({ source: TokenListSource(['<mint>']), rules })` returns a report with correct
  entry price/time pulled live from Coingecko.
- Snapshot runs produce **identical** output to today (regression guard).
- A malformed or unindexed token is skipped with a clear per-item note, not a crash.
