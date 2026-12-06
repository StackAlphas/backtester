import type { RuleSet } from './types';

export function priceImpact(tradeUsd: number, liquidityUsd: number): number {
  if (!(tradeUsd > 0)) return 0;
  // Floor the reserve so a near-zero exit pool yields ~total impact (the rug/unsellable signal).
  const quoteReserve = Math.max(liquidityUsd * 0.5, 1);
  return tradeUsd / (quoteReserve + tradeUsd);
}

export interface Fill {
  slippageUsd: number;
  feeUsd: number;
}

export function sideCost(tradeUsd: number, liquidityUsd: number, rules: RuleSet): Fill {
  const slip = priceImpact(tradeUsd, liquidityUsd);
  return {
    slippageUsd: tradeUsd * slip,
    feeUsd: tradeUsd * (rules.swapFeeBps / 10_000) + rules.fixedFeeUsd,
  };
}

export function exitLiquidity(
  entryLiquidityUsd: number,
  entryPrice: number,
  exitPrice: number,
  exitWindowVolumeUsd?: number
): number {
  // Unknown entry liquidity (data gap): fall back to real traded volume rather than a zero reserve
  // proxy, so a token with genuine volume stays sellable instead of looking rugged.
  const known = entryLiquidityUsd > 0;
  const priceScaled = !known
    ? null
    : entryPrice <= 0
    ? entryLiquidityUsd
    : Math.max(entryLiquidityUsd * (exitPrice / entryPrice), 0);
  if (exitWindowVolumeUsd == null) return priceScaled ?? Number.POSITIVE_INFINITY;
  return known ? Math.max(Math.min(priceScaled!, exitWindowVolumeUsd), 0) : Math.max(exitWindowVolumeUsd, 0);
}
