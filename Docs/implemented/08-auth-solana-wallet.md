# Module 08 — Auth & Solana wallet

> **Lead milestone:** M2 · **Status:** Planned
> Also the module that strengthens the weakest judging axis: *meaningful Solana integration*.

## Current state

Solana usage is **read-only onchain data** (pools, trades, OHLCV via Coingecko, network
`solana`). This qualifies for the track but is the thinnest Solana story — no wallet, no
signature, no payment, no Actions/Blinks.

## Target state

- **Sign-in with Solana** (wallet signature) as the auth primitive — no email/passwords. Fits a
  Solana product and doubles as the identity for saved runs ([07](../implemented/07-persistence-data-model.md)).
- **Wallet execution-quality report** (`WalletSwapsSource`, [01](../implemented/01-universe-sources.md)): a
  connected wallet's real past swaps become the universe; compare each fill to the market price at
  that moment and total the hidden slippage cost. This reuses the existing fill engine and is the
  track's "execution-quality" prompt.
- Optional: a **Blink** to share a backtest result inside Solana wallets.

## Tasks

- [x] `[done 2026-12-05]` **Connect + sign-in**, dependency-free: injected provider (`window.solana`)
      connects and signs a timestamped nonce; **server verifies the Ed25519 signature with Node's
      built-in WebCrypto** (no `@solana/web3.js`/tweetnacl) and binds an httpOnly session cookie to
      the pubkey. Routes: `GET/POST/DELETE /api/auth/solana`. UI: Connect/Disconnect in the header.
      Message carries `ts:` for ±5min replay bounding (no server store needed yet).
- [ ] `[M2]` Server-side signature verification → session bound to the wallet pubkey. ✅ (above)
- [x] `[done 2026-12-05]` **Wallet execution-quality report.** V5 probe confirmed
      `GET /onchain/networks/solana/wallets/{addr}/trades` (rows carry `pool_address`, `kind`,
      fill prices, volume, ts). `lib/wallet/execution.ts` compares each fill to the **typical price
      of the candle covering the trade moment** (minute, else hour) — real execution slippage, not
      momentum — totalling hidden cost, avg slippage bps, and hidden drag %. Route
      `GET /api/wallet/execution` (session wallet or `?address=`). UI: "Your execution quality"
      panel with tiles + worst-fills table (wallet-gated). Verified: avg ~415 bps, ~7.5% drag on a live wallet.
- [ ] `[M2]` (Stretch) A Blink/Action that renders a shareable backtest summary.

## Files touched

- New: `lib/auth/solana.ts`, `lib/backtest/sources/wallet-swaps.ts`, wallet UI components
- Edit: API routes to gate saved-run writes on the session ([05](../implemented/05-api-layer.md))

## Decisions

- **Signature auth, not OAuth/email** — minimal, on-brand, and the pubkey is the natural owner
  key for saved runs.
- Execution-quality **reuses the fill model** rather than a parallel code path — one honesty
  engine, many universes.
- Keep auth **optional for core use:** anonymous users can still backtest and share stateless
  permalinks; sign-in only unlocks saved history + wallet analysis.

## Acceptance criteria

- A user connects a wallet, signs once, and sees their own swaps analyzed for slippage.
- Saved runs are owned by the wallet and listed on return.
- Unauthenticated backtesting still works end to end.

## Judging note

This module is what turns "uses Solana data" into "meaningful Solana integration" (wallet connect
+ signature + a wallet-specific product), directly addressing that scoring axis.
