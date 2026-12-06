import type { RuleSet } from './backtest/types';

/**
 * Default rule set. Entry filters are applied to the universe and drive the survivorship funnel;
 * defaults are tuned to the recorded fresh-launch universe (liquidity/volume gates on, holder/age/
 * concentration gates off so sparse data isn't over-excluded) — tighten any of them to watch the
 * funnel cut. A metric that is missing (≤0) is never excluded. Exits mirror the live autopilot
 * (2× take-profit full exit, 25% stop, 25% trailing).
 */
export const DEFAULT_RULESET: RuleSet = {
  minAgeMinutes: 0, // fresh launches allowed (the scanner's real posture)
  maxAgeHours: 168, // 7 days
  minLiquidityUsd: 12000,
  minVolume24hUsd: 5000,
  minHolders: 0, // off by default (holder data is sparse); raise to filter
  maxTop10Pct: 100, // off by default; lower (e.g. 20) to filter concentrated tokens

  tpPct: 100, // +100% => 2x, full exit
  slPct: 25,
  trailPct: 25,
  maxHoldDays: 14,

  tradeUsd: 20, // ~0.1 SOL
  swapFeeBps: 100, // ~1% round trip (Jupiter/DEX)
  fixedFeeUsd: 0.1, // priority + network, per side
  rugRecoveryFactor: 0, // honeypot/rug => ~0 recoverable
};

export function mergeRuleSet(partial: Partial<RuleSet> | undefined): RuleSet {
  return { ...DEFAULT_RULESET, ...(partial ?? {}) };
}
