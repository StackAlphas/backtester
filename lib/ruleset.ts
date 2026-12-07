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

// The exact strategy the "Backtested" discovery screen runs with: moderate exits + opened entry
// filters so every candidate is judged on its honest result. Clicking a passed card reuses this so
// the full backtest reproduces the card's number.
export const SCREEN_RULES: Partial<RuleSet> = {
  tpPct: 100,
  slPct: 25,
  trailPct: 40,
  maxHoldDays: 14,
  tradeUsd: 50,
  minLiquidityUsd: 0,
  minVolume24hUsd: 0,
  minHolders: 0,
  maxTop10Pct: 100,
  minAgeMinutes: 0,
  maxAgeHours: 1e9,
};

export function mergeRuleSet(partial: Partial<RuleSet> | undefined): RuleSet {
  return { ...DEFAULT_RULESET, ...(partial ?? {}) };
}
