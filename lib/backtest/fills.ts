import type { RuleSet } from './types';

/**
 * Fee + slippage model — the honesty layer. Every assumption is explicit and surfaced
 * in the report. We size each fill against the pool's reserve so that thin pools charge
 * real slippage, and we haircut the exit when the pool can't actually absorb the sell.
 */

/** Price impact of trading `tradeUsd` into a pool whose total reserve is `liquidityUsd`.
 *  Constant-product approximation on the quote side (~half the reserve). Returns a fraction 0..1.
 *
 *  Unknown liquidity (<=0) returns 0: we have no basis to model impact, so we do NOT fabricate a
 *  cost. The previous `Math.max(liquidityUsd*0.5, 1)` floor treated an unknown pool as ~$1, which
 *  charged ~98% slippage on a normal trade and made every strategy look like a near-total loss
 *  regardless of price action. Callers flag the unknown-liquidity case for the Reality Score. */
export function priceImpact(tradeUsd: number, liquidityUsd: number): number {
  if (!(liquidityUsd > 0) || !(tradeUsd > 0)) return 0;
  const quoteReserve = liquidityUsd * 0.5; // > 0 here, so no fabricated floor needed
  return tradeUsd / (quoteReserve + tradeUsd); // 0..1
}

export interface Fill {
  slippageUsd: number;
  feeUsd: number;
}

/** Cost of one side (buy or sell) of a `tradeUsd` trade at a given pool liquidity. */
export function sideCost(tradeUsd: number, liquidityUsd: number, rules: RuleSet): Fill {
  const slip = priceImpact(tradeUsd, liquidityUsd);
  return {
    slippageUsd: tradeUsd * slip,
    feeUsd: tradeUsd * (rules.swapFeeBps / 10_000) + rules.fixedFeeUsd,
  };
}

/**
 * Estimate pool liquidity at exit.
 *
 * We don't get per-candle reserves from OHLCV, so we combine two signals:
 *  1. a price-proportional reserve proxy (a pump deepens the pool, a dump drains it), and
 *  2. the real traded volume in the exit window — you cannot pull materially more than what
 *     actually changes hands, so a pool whose volume has collapsed (dead/rugged) can't absorb
 *     the sell no matter the quoted price.
 *
 * The binding constraint is the smaller of the two. Without the volume signal (proxy only) the
 * price-proportional term alone can never breach the sellability ceiling — a paper "winner" in a
 * dead pool would always look exitable — so the volume cap is what makes the rug case real.
 */
export function exitLiquidity(
  entryLiquidityUsd: number,
  entryPrice: number,
  exitPrice: number,
  exitWindowVolumeUsd?: number
): number {
  const priceScaled = entryPrice <= 0 ? entryLiquidityUsd : Math.max(entryLiquidityUsd * (exitPrice / entryPrice), 0);
  if (exitWindowVolumeUsd == null) return priceScaled;
  return Math.max(Math.min(priceScaled, exitWindowVolumeUsd), 0);
}
