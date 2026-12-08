# Module 13 — Submission & judging readiness

> **Lead milestone:** Hackathon cut (by the 10-day deadline) · **Status:** Planned
> Goal: not just *meet* every judging criterion and submission requirement, but **substantially
> exceed** on each. This module is the rubric map + the deliverables + the demo.

## Context

Long Tail — **Trading & Financial Markets** track (Coingecko × Superteam, Solana). Submissions
open, ~10 days left; winners announced 22 Dec. USDC for 1st–3rd + API plans. Our concept — a
**survivorship-bias-free DEX strategy backtester with honest fees/slippage** — is literally the
track's first listed example idea, so the bar is: execute it better than anyone and add the daily
discovery loop + Solana + delight on top.

## Judging scorecard — how we MEET and EXCEED each axis

| Axis | Baseline (meets) | How we **exceed** |
|---|---|---|
| **Usefulness** (used next week?) | a backtester a trader runs | **daily "survivors" discovery** → used *daily*, not once; one-click **discover → backtest** loop; watchlists/alerts ([10](../implemented/10-discovery-leaderboard.md), [12](../implemented/12-ux-and-delight.md)) |
| **Coingecko data at work** | uses OHLCV | **deep + exclusive use:** dead-pool OHLCV retention (the whole thesis), minute history, **exclusive megafilter**, pool trades, **token security** (`is_honeypot`, mint/freeze authority), holders, **`unique_traders`**; optional **WebSocket** live leaderboard prices ([02](../implemented/02-coingecko-client-cache.md), [10](../implemented/10-discovery-leaderboard.md)) |
| **Execution** (run from README) | it runs | **one-command run**, seeded demo universe needs only a key, **persisted cache** = fast judge run, **tests**, a **live hosted URL** ([05](../implemented/05-api-layer.md), [07](../implemented/07-persistence-data-model.md), [09](../implemented/09-testing-validation.md)) |
| **Solana integration** | onchain data (network `solana`) | + **Sign-in with Solana**, **wallet execution-quality report**, a shareable **Blink/Action** ([08](../implemented/08-auth-solana-wallet.md), [12](../implemented/12-ux-and-delight.md)) |
| **Design & demo** | clean UI | **Reality Check reveal**, **share cards**, no-wall first run, mobile, a tight **scripted 3-min story** ([12](../implemented/12-ux-and-delight.md)) |
| **Track lens** (numbers right, risk handled) | fees + slippage shown | **survivorship-bias-free + sellability haircut + reconciled entry prices (V1) + minute intrabar fills + anti-overfit parameter sweep + every number verifiable to source** ([03](../implemented/03-simulation-engine.md), [04](../implemented/04-report-analytics.md), [09](../implemented/09-testing-validation.md)) |

Our **anchor axis** is the track lens — we dominate "are the numbers right, is risk handled." The
discovery loop + Solana + delight are how we also exceed the *other* five instead of only the one.

## Hackathon cut — the exact scope to ship by the deadline

**In scope** (end-to-end, demoable, runnable from README):
- Self-serve **BYO-token backtest** ([01](../implemented/01-universe-sources.md), [05](../implemented/05-api-layer.md), [06](../implemented/06-frontend-ui.md))
- Honest engine + **entry integrity** + **minute intrabar fills** + **parameter sweep** ([03](../implemented/03-simulation-engine.md), [04](../implemented/04-report-analytics.md))
- **Discovery leaderboard**: top-5 survivors with the check log ([10](../implemented/10-discovery-leaderboard.md))
- **Persisted OHLCV cache** so a judge's run is instant ([02](../implemented/02-coingecko-client-cache.md), [07](../implemented/07-persistence-data-model.md))
- **Solana:** Sign-in with Solana + a **share Blink** (minimum); wallet execution-quality if time ([08](../implemented/08-auth-solana-wallet.md))
- **UX signatures:** Reality Check reveal, share cards, no-wall onboarding ([12](../implemented/12-ux-and-delight.md))
- **Deliverables** below.

**Out of scope for the cut** (longer-runway, and a demo *liability* here):
- **Module 11 sessions / IP + precise geolocation** — not needed for judging, and a location
  permission prompt mid-demo hurts more than helps. Build it after the hackathon.

## Submission deliverables (the checklist)

- [x] **README** — setup, `.env.example` (no real keys ✓), "How Coingecko API is used", "How Solana
      is used", built-from-1-Dec, **Deploy (Vercel)** section + API route list. *(Screenshots pending.)*
- [x] **Coingecko attribution** — UI footer badge + README.
- [x] **Build + tests green** — `next build` passes (20 routes), 21/21 Vitest, `tsc` clean, API
      smoke tests 200. Key safe (only `.env.example` tracked; no `CG-` key in the repo).
- [x] **Docs** — the `Docs/{implemented,ongoing}` tree is the design record (planned/ is empty).
- [x] **Submission write-up** — `SUBMISSION.md` (judge-facing, ready to paste into Earn) with links placeholders.
- [x] **Saved-run snapshots** `/r/<id>` for sharing frozen results (file-backed).
- [x] **Public GitHub repo** — https://github.com/StackAlphas/backtester (`main`, sole-authored).
- [x] **Live app/demo URL** — https://stackalpha.xyz (Vercel, redeploys on push).
- [x] **Demo video ≤ 3 min** — https://youtu.be/wor0-zn_QyU
- [x] **Screenshots** in README — 6 clean captures in `screenshots/` (discovery, Reality Check, buy, funding, LP, mobile).

## Demo video script (3 minutes)

1. **0:00–0:20 Hook:** "Every Solana backtest lies, because the losers disappear." Land on the
   discovery board — *today's survivors* — no sign-in.
2. **0:20–1:10 The reveal:** pick a coin that looked like a 5×. Run the backtest. **Reality Check**
   animates paper 5× → realized 1.1×, rug count, survivorship delta. "This is the gap nobody shows."
3. **1:10–1:50 Why it's right:** tap a number → the Coingecko candle + assumptions; show the
   **dead-pool** that free sources dropped; show fees/slippage/sellability. "The numbers are real."
4. **1:50–2:30 Make it yours:** paste your own token, tune a slider live, watch the Reality Score
   move; one-click from a survivor to a backtest.
5. **2:30–3:00 Solana + share:** connect wallet, generate a **share Blink** of the result; close on
   the one-line value prop + live URL.

## Eligibility & integrity guardrails

- **Built from 1 Dec, clearly separated:** this is a **new standalone repo** (first commit Dec
  2026); it only *reads a snapshot* of the pre-existing Stack Alpha scanner as a bias-free test
  universe. README must state this plainly (it does — keep it airtight as features grow). Every new
  feature here is post-1-Dec.
- **No leaked keys — verified 2026-12-05:** `.env.local` is **not** tracked; `.gitignore` ignores
  `.env*` with `!.env.example`; the only `CG-` string in the repo is the `CG-...` placeholder.
  Re-run a secret scan before the final push.
- **No fabricated results:** the snapshot is real recorded calls; all numbers derive from live
  Coingecko. The honesty thesis makes fabrication self-defeating — lean into it.
- **One project, one track:** Trading track only.

## Avoid the "not considered" bucket

- Not a reskinned Builder Kit recipe — our engine (fills, sellability, survivorship delta,
  discovery survivor-ranking) is original and substantially beyond the "Screener with a decision
  log" reference.
- Coingecko is **core, not decorative** — every headline number comes from it, including exclusive
  endpoints.
- A **working build**, not slides — the live URL + repo + tests prove it.

## Acceptance criteria

- A judge opens the live URL and sees value in < 10s with no setup.
- A judge clones the repo and runs it from the README with only a Coingecko key.
- Every judging axis has a concrete, demoable artifact (scorecard above).
- The 3-minute video tells the whole story and ends on a live link.
