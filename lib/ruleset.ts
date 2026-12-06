import type { RuleSet } from './backtest/types';

export const DEFAULT_RULESET: RuleSet = {
  minAgeMinutes: 0,
  maxAgeHours: 168,
  minLiquidityUsd: 12000,
  minVolume24hUsd: 5000,
  minHolders: 0,
  maxTop10Pct: 100,

  tpPct: 100,
  slPct: 25,
  trailPct: 25,
  maxHoldDays: 14,

  tradeUsd: 20,
  swapFeeBps: 100,
  fixedFeeUsd: 0.1,
  rugRecoveryFactor: 0,
};

export function mergeRuleSet(partial: Partial<RuleSet> | undefined): RuleSet {
  return { ...DEFAULT_RULESET, ...(partial ?? {}) };
}
