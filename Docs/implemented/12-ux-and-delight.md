# Module 12 — UX & delight

> **Lead milestone:** M1 (signature items in the hackathon cut) · **Status:** Planned
> Serves the judging axis **"Design and demo: clear UX and a clear 3-minute story."**

## Design principle

The product's core truth — *"your 3× was really 1.1×"* — is emotionally a **downer**. The entire
UX job is to make honesty feel **empowering and fun**, never scolding. Every reveal should land as
*"good thing I know that"* — a moment, a score, a saved-you-from — not *"you're dumb."*

Two personas, one engine: the **degen** (wants dopamine, flex, streaks) and the **quant/LP** (wants
clean, reproducible, no gimmicks). This is the **user's choice**, not ours — see the mode toggle.

## Display mode — user's choice (first-class toggle)

**Decided: exactly two modes** (not three) — one fun, one serious — a visible, persisted switch the
user controls at any time:

| Mode | For | What changes |
|---|---|---|
| **Play** (default) | degens / first-timers | Reality Check animation, Reality Score, streaks, share cards, playful microcopy, motion |
| **Pro / clean** | quants / LPs / fast re-runs | no animations or gamification, dense tables, numbers-first, CSV/export front-and-centre, muted copy |

Non-negotiables so the toggle never hurts trust:
- **Identical numbers in both modes** — Pro only strips *presentation*, never changes a computed
  value, assumption, or result.
- **Switchable anytime**, mid-session, without re-running; the current result just re-renders.
- **Remembered** per user (preference persisted; respects `prefers-reduced-motion` as the default
  for Play's motion).
- A deep-link/permalink can carry the mode so a shared Pro result opens clean for a serious viewer.

## Signature experiences

### 1. "The Reality Check" reveal `[M1 — hackathon cut]` — ✅ DONE (2026-12-05)
When a backtest finishes, the paper-peak number ticks **up** to something exciting (3.2×), pauses,
then **collapses** down to the realized number with the **survivorship delta** and rug count flying
out. The gut-punch *is* the product — and it's the screenshot the demo video is built around.

### 2. Reality Score + "what it saved you from" `[M1]`
- A single **0–100 Reality Score** per strategy (how much paper gain was real + how well risk was
  handled). People chase a higher score by tuning rules — honesty becomes a game of *improvement*.
- **"What this saved you from":** *"This rule would've put you in 7 unsellable rugs — worth $340."*
  Losses reframed as wins.

### 3. Share cards / Blinks `[M1 — hackathon cut, Solana tie-in]` — ✅ share card DONE (2026-12-06)
Shareable **OG result card** at `/api/og` (1200×630 PNG via `next/og`): paper→real, Reality Score,
win rate, survivorship gap, token label — the "receipt" to post. "Share card" button on the result.
*Remaining stretch: a Solana Blink wrapper.*

Auto-generated share image + permalink: *"62% win rate on paper, 1.1× real. Backtested honest."*
Degens post receipts; every share links back. On Solana, a **Blink** makes a result shareable
**inside wallets** → serves the "meaningful Solana" axis too ([08](../implemented/08-auth-solana-wallet.md)).

### 4. Play-first onboarding (no wall) `[M1 — hackathon cut]`
Discovery + a demo backtest run **instantly on landing** — no key, no sign-up. The key wall appears
only when testing *your own* token. Wow first, ask later. Critical for the judge's first 10 seconds.

## Interaction polish

- **Tuning as play** `[M1]`: exit rules as **sliders that re-run live**, win-rate/score moving as you
  drag; **presets** ("Degen", "Conservative", "My autopilot") so nobody starts from a blank form.
- **Trust-by-tapping** `[M1]`: every number is clickable → *"where did this come from?"* shows the
  Coingecko candle + the assumption. Verifiability = trust (for users and judges).
- **Single-trade replay** `[M1]`: a scrubber animating the price path with entry/TP/SL/exit markers
  — *"here's where your stop fired."* Satisfying and educational.
- **Daily survivor drop** `[M1]`: "today's 5 survivors" + a streak + optional Telegram/push — the
  habit loop ([10](../implemented/10-discovery-leaderboard.md)).
- **Mobile-first, thumb-friendly** `[M1]`: users are in a Telegram group on a phone, not at a desk.
- **Microcopy with trader-native personality** — wry, honest ("you'd have been exit liquidity here"),
  never cringe.
- **Delight details** `[M2]`: tasteful motion, empty/first-run states that teach, light haptics on
  mobile, a 20-second interactive "with vs without the dead pools" survivorship explainer.

## Files touched

- Edit: [`app/page.tsx`](../../app/page.tsx) + `app/components/*` ([06](../implemented/06-frontend-ui.md))
- New: a share-card renderer (OG image route), the Reality Check animation, slider controls
- Follow the **dataviz** + **artifact-design** conventions for any new chart/visual.

## Tasks (mode)

- [ ] `[M1]` **Play ⇄ Pro/clean toggle** in the UI, persisted per user ([06](../implemented/06-frontend-ui.md)),
      defaulting to Play (Pro-ish if `prefers-reduced-motion`).
- [ ] `[M1]` Gate all animation/gamification behind the mode flag; Pro renders dense tables + export.
- [ ] `[M1]` Carry mode in the permalink so shared results open in the chosen mode.

## Decisions

- **Honesty-as-dopamine** is the brand — reveal, score, saved-you-from — never a scold.
- **Pro/clean mode is the user's choice** — a persisted toggle, switchable anytime, that changes
  only presentation, never the numbers. Default Play; honors `prefers-reduced-motion`.
- **No-wall first run** is non-negotiable for demo impact.
- Gamification never touches the **numbers** — it frames them, the engine stays conservative.

## Acceptance criteria

- A first-time visitor gets a striking result within ~10s, no key.
- The Reality Check reveal reads clearly in a muted 3-minute screen recording.
- A finished backtest produces a shareable card + permalink in one click.
- The **Play ⇄ Pro toggle** switches presentation instantly, persists across sessions, and both
  modes show byte-identical numbers/assumptions for the same run.
