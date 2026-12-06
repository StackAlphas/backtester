# Module 11 — Sessions & activity tracking

> **Lead milestone:** M1 (bootstrap can land in M0) · **Status:** Planned
> Captures a session per browser, the user's activity, and **IP + location per session**.

## Requirement

> Each browser that loads the site opens a **session**. That session records the user's activity.
> **IP address and location are captured per session.**

## Important: this is personal data

IP addresses and location are **personal data** under GDPR/CCPA. That doesn't block the feature —
session analytics with IP/geo is standard — but a product real people use has to handle it
correctly or it's a liability. This module builds the capture **and** the guardrails together.
See **Privacy & compliance** below. (Also aligns with the repo's own rule: user data is private
and never leaves the system to third parties without need.)

## What a "session" is

- Created on **first page load** from a browser with no session cookie.
- Identified by an opaque **session id** (random UUID) stored in a cookie; a long-lived
  **visitor id** cookie optionally ties repeat sessions from the same browser.
- A session row holds: `id`, `visitor_id`, `created_at`, `last_seen_at`, `user_agent`,
  **`ip` (full)**, **coarse geo** (`country`, `region`, `city`), **precise geo**
  (`lat`, `lng`, `accuracy_m`, `geo_captured_at`), `geo_permission`
  (`granted` / `denied` / `prompt`), `wallet` (null until sign-in — [08](../implemented/08-auth-solana-wallet.md)).
- **Activity events** (page views, backtest runs, discovery views, param changes, exports) are
  recorded against the session id, each stamped with time (+ server-side IP/geo at event time).

## Capturing IP & location

> **Decided for this product:** capture the **full IP** and **precise browser geolocation**
> (lat/lng via the permission prompt). Coarse IP-geo is kept as a fallback when the user denies
> the location permission. Both are sensitive — see **Privacy & compliance**.

| Source | How | Notes |
|---|---|---|
| **IP — full** | From the request on the server (`x-forwarded-for` / platform header). **Never** from the client. | **Stored full** (`ip_mode = full`). High-sensitivity → encrypt + access-control + retention policy. |
| **Precise location (primary)** | Browser **Geolocation API** (`navigator.geolocation.getCurrentPosition`) → **lat/lng + accuracy**. **Requires an explicit permission prompt.** | Captured on load / first relevant action, behind consent. Store `lat, lng, accuracy_m, captured_at`. |
| **Coarse location (fallback)** | **Vercel edge geo headers** (`x-vercel-ip-country/region/city`) — derived from IP at the edge, **no third-party call**. | Used when the user **denies** or dismisses the geolocation prompt, so every session still has *some* location. |
| Coarse location (self-host alt) | Bundled **MaxMind GeoLite2** DB queried in-process. | If not on Vercel; avoids sending IPs to an external geo API. |

> **Do not** send the user's IP to an external geolocation API — prefer edge geo headers or a
> self-hosted DB so the raw IP never leaves our infra. Precise lat/lng comes from the **browser**,
> not from the IP.

## Architecture

- **Session bootstrap:** Next.js **middleware** issues the session cookie on first request and
  captures IP/geo from edge headers into a short-lived request context.
- **Session store:** a `session` row upserted on first load; `last_seen_at` bumped on activity
  ([07](../implemented/07-persistence-data-model.md)).
- **Event ingestion:** `POST /api/events` with `{ sessionId, type, payload }`; the **server**
  stamps IP/geo/time (never trust client-sent IP/geo). Batched + `sendBeacon` from the client so
  it's cheap and survives navigation. ([05](../implemented/05-api-layer.md))
- **Server-side events too:** backtest/discovery API routes log their own events against the
  session, so activity is captured even without client JS.
- **Link to identity:** on Sign-in with Solana ([08](../implemented/08-auth-solana-wallet.md)), stamp `wallet`
  onto the current session (and optionally backfill the visitor's prior sessions).

## Event taxonomy (initial)

`page_view` · `backtest_run` (universe kind, rule set, result summary) · `discovery_view`
(window) · `backtest_from_discovery` · `param_change` · `export` · `share` · `wallet_connect`.
Keep payloads small and **free of secrets** (never log the Coingecko key or raw wallet signatures).

## Tasks

- [ ] `[M0]` Session-bootstrap middleware: issue session/visitor cookies, capture **full IP** +
      edge coarse geo.
- [ ] `[M0]` `session` table + upsert on first load ([07](../implemented/07-persistence-data-model.md)).
- [ ] `[M1]` **Precise geolocation flow:** request `navigator.geolocation` behind the consent
      step; on `granted`, POST lat/lng/accuracy to the server (stamped onto the session); on
      `denied`, record `geo_permission=denied` and keep the coarse edge geo. Re-prompt policy
      defined (don't nag).
- [ ] `[M1]` `event` table + `POST /api/events` ingestion (server-stamped IP/geo/time, batched).
- [ ] `[M1]` Client tracker: `sendBeacon`-based, batched, fires the taxonomy above.
- [ ] `[M1]` Server-side event logging inside backtest/discovery routes.
- [ ] `[M1]` **Privacy guardrails** (see below): consent gate, retention job, config flags.
- [ ] `[M2]` Link session → wallet on sign-in ([08](../implemented/08-auth-solana-wallet.md)).
- [ ] `[M2]` Internal analytics view (sessions over time, geo breakdown, funnel discover→backtest).

## Files touched

- New: `middleware.ts`, `lib/sessions/{context,store,geo}.ts`, `lib/analytics/{client,events}.ts`,
  `app/api/events/route.ts`
- Edit: [`app/api/backtest/route.ts`](../../app/api/backtest/route.ts) and the discovery route
  (server-side event logging), [07](../implemented/07-persistence-data-model.md) schema

> **Next.js 16 note:** per [AGENTS.md](../../AGENTS.md), confirm the **middleware** API + how edge
> geo/IP headers are exposed in this version against `node_modules/next/dist/docs/` before writing.

## Privacy & compliance (build these with the capture, not after)

- **Lawful basis / consent:** show a consent notice; gate non-essential analytics on acceptance
  (EU especially). A strictly-necessary session cookie can be exempt, but IP/geo analytics usually
  needs consent. Make tracking **config-flagged** so it can be disabled per deployment.
- **Consent is load-bearing here.** Full IP + **precise** lat/lng is the most sensitive
  combination, so it needs **explicit, informed, revocable consent** before capture (the browser
  permission prompt covers geolocation; the consent notice must also cover full-IP storage). No
  precise location is requested or stored until the user accepts.
- **IP mode = `full`** (per product decision). Because the raw IP is retained, treat it as
  high-sensitivity: see Security/Retention below. (The `truncated`/`hashed` modes remain available
  as config for other deployments, but this one runs `full`.)
- **Retention:** full IP and precise geo still get a **defined retention window** (configurable) and
  an auto-purge job — "we keep the full IP" is not "forever." Keep aggregates long-term; expire the
  raw sensitive fields.
- **Access & deletion:** a path to export/delete a visitor's data (DSAR), keyed by
  `visitor_id` / `wallet`. Revoking consent stops capture and triggers deletion of precise geo.
- **Security (raised bar):** encrypt IP + lat/lng at rest (column-level or app-layer); restrict
  read access to the authenticated analytics view ([08](../implemented/08-auth-solana-wallet.md)); audit-log who
  queries it. **Never** exposed in client responses, exports, or shareable permalinks
  ([05](../implemented/05-api-layer.md)); never sent to third parties.
- **Transparency:** a clear privacy note stating that full IP and precise location are collected,
  why, how long they're kept, and how to revoke/delete.

## Decisions

- **Precise browser geolocation (lat/lng) + full IP** are captured (product decision), behind an
  explicit permission prompt / consent; coarse edge geo is the fallback when location is denied.
- **Edge geo headers over any third-party IP-geo API** — keeps the raw IP inside our infra; precise
  lat/lng comes from the browser, not the IP.
- **Server stamps IP/geo/time** — client-sent IP is never trusted; the client only supplies the
  browser's lat/lng (which can't be derived server-side).
- **Encrypt IP + precise geo at rest; access-controlled + audited reads; defined retention window.**
- **Tracking is config-flagged and consent-gated**; session is anonymous until sign-in.

## Open questions

1. ~~Location granularity~~ — **RESOLVED:** **precise browser geolocation** (permission prompt),
   coarse edge geo as denial fallback.
2. ~~IP retention mode~~ — **RESOLVED:** **full IP**. (Still encrypted, access-controlled, and on a
   retention window.)
3. **Consent model & retention window** for the target markets (EU/US/global) — with full IP +
   precise location this drives opt-in vs opt-out and the purge period. Needs a product/legal call
   before launch.
4. **When to prompt** for location — on first load, or on a specific action? Affects grant rate and
   perceived intrusiveness.

## Acceptance criteria

- A fresh browser load creates exactly one session with **full IP + coarse geo** captured
  server-side; after the permission prompt is accepted, **precise lat/lng + accuracy** are attached.
- A denied prompt records `geo_permission=denied` and the session keeps coarse edge geo.
- Repeat loads reuse the session/visitor; activity events attach to the right session.
- IP + precise geo are **encrypted at rest** and never appear in any client-facing response,
  export, or permalink; the analytics view requires auth.
- Retention job purges raw IP + precise geo + events past the configured window; consent flag
  disables capture and revocation deletes precise geo.
