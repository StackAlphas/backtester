# Module 07 — Persistence & data model

> **Lead milestone:** M0 (cache) → M2 (saved runs) · **Status:** Planned

## Current state

No live database. The app ships a **read-only JSON snapshot**
([`data/recorded-calls.json`](../../data/recorded-calls.json), 372 calls out of 124,532 logged
candidates), exported once from a private Neon DB via
[`scripts/export-recorded-calls.ts`](../../scripts/export-recorded-calls.ts). OHLCV is cached only
in process memory (cold every serverless invocation).

## Target state

Reuse **Neon/Postgres** (already in the team's stack) for two things:

1. **OHLCV cache** `[M0]` — the cost/latency fix ([02](../implemented/02-coingecko-client-cache.md)).
2. **Saved runs** `[M2]` — persisted backtests per signed-in wallet, powering permalinks,
   history, and A/B compare.

The shipped snapshot **stays** as the zero-config demo universe; persistence is additive.

## Schema (draft)

```sql
-- OHLCV cache (M0)
CREATE TABLE ohlcv_cache (
  pool          text    NOT NULL,
  timeframe     text    NOT NULL,      -- 'minute' | 'hour' | 'day'
  aggregate     int     NOT NULL DEFAULT 1,
  window_start  bigint  NOT NULL,      -- unix seconds
  window_end    bigint  NOT NULL,
  candles       jsonb   NOT NULL,
  fetched_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pool, timeframe, aggregate, window_start, window_end)
);

-- Saved runs (M2)
CREATE TABLE saved_run (
  id         text PRIMARY KEY,         -- short id for /r/<id>
  wallet     text,                     -- signer; null = anonymous permalink
  universe   jsonb NOT NULL,           -- {kind, tokens?, basis?}
  rules      jsonb NOT NULL,
  report     jsonb NOT NULL,           -- the computed BacktestReport (immutable)
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Sessions & activity (Module 11) — IP/geo are PII; see retention/minimization there.
CREATE TABLE session (
  id             text PRIMARY KEY,     -- opaque session id (cookie)
  visitor_id     text,                 -- long-lived browser id (repeat sessions)
  wallet         text,                 -- null until Sign-in with Solana (M2)
  ip             inet,                 -- FULL IP (product decision) — encrypt at rest
  country        text,                 -- coarse geo (edge headers / fallback)
  region         text,
  city           text,
  lat            double precision,     -- precise geo (browser Geolocation API) — encrypt at rest
  lng            double precision,
  accuracy_m     double precision,
  geo_permission text,                 -- 'granted' | 'denied' | 'prompt'
  geo_captured_at timestamptz,
  user_agent     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE event (
  id          bigserial PRIMARY KEY,
  session_id  text NOT NULL REFERENCES session(id),
  type        text NOT NULL,           -- page_view | backtest_run | discovery_view | ...
  payload     jsonb,                   -- small, no secrets
  ip          inet,                    -- server-stamped at event time (per config mode)
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_session_idx ON event (session_id, created_at);
```

> **Retention & security:** full `ip` + precise geo (`lat/lng`) are **encrypted at rest** and read
> only by the authenticated analytics view. A scheduled job purges raw `ip`, precise geo, and old
> `event` rows past the configured window ([11](../implemented/11-sessions-activity-tracking.md)); long-term keep
> only aggregates. IP/geo are **never** returned to clients or included in permalinks.

## Tasks

- [ ] `[M0]` Provision a Neon database + connection via env (`DATABASE_URL`); pick a thin query
      layer (plain `pg` / `postgres.js`) — no heavy ORM.
- [ ] `[M0]` `ohlcv_cache` table + read/write used by [02](../implemented/02-coingecko-client-cache.md).
- [ ] `[M0]` Cache-eviction policy: historical windows immutable; trailing window short TTL.
- [ ] `[M0]` `session` table + upsert on first load ([11](../implemented/11-sessions-activity-tracking.md)).
- [ ] `[M1]` `event` table + retention job (purge raw IP/events past window) ([11](../implemented/11-sessions-activity-tracking.md)).
- [ ] `[M2]` `saved_run` table + `/r/<id>` view route ([05](../implemented/05-api-layer.md)).
- [ ] `[M2]` Associate saved runs with the signed-in wallet ([08](../implemented/08-auth-solana-wallet.md)).
- [ ] Ops: migrations checked into the repo; never commit `DATABASE_URL` or keys.

## Decisions

- **Neon/Postgres over KV** for the primary store (already in the stack, relational queries for
  history/compare). A KV hot layer is optional later, not now.
- **Reports are immutable** once saved — a permalink always reproduces exactly what was shown.
- The **snapshot export script stays** as-is; this module never reaches back into the private
  scanner DB at runtime (preserves the "runs with only a Coingecko key" clone story for the demo).

## Acceptance criteria

- Cold run populates `ohlcv_cache`; warm run reads from it with zero Coingecko calls.
- A saved run is retrievable by id and renders identically to when it was created.
- No secret is committed; migrations run clean on a fresh database.
