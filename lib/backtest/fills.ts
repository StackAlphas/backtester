import type { RuleSet } from './types';

/**
 * Fee + slippage model — the honesty layer. Every assumption is explicit and surfaced
 * in the report. We size each fill against the pool's reserve so that thin pools charge
 * real slippage, and we haircut the exit when the pool can't actually absorb the sell.
 */

/** Price impact of trading `tradeUsd` into a pool whose total reserve is `liquidityUsd`.
 *  Constant-product approximation on the quote side (~half the reserve). Returns a fraction. */
export function priceImpact(tradeUsd: number, liquidityUsd: number): number {
  const quoteReserve = Math.max(liquidityUsd * 0.5, 1);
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
 * Estimate pool liquidity at exit. We don't get per-candle reserves from OHLCV, so we
 * model reserves as roughly proportional to price (token reserve ~constant): a pump makes
 * the pool deeper (easier to sell), a collapse makes it shallow (hard/impossible to sell).
 * Conservative and defensible; documented as an assumption.
 */
export function exitLiquidity(
  entryLiquidityUsd: number,
  entryPrice: number,
  exitPrice: number
): number {
  if (entryPrice <= 0) return entryLiquidityUsd;
  return Math.max(entryLiquidityUsd * (exitPrice / entryPrice), 0);
}
