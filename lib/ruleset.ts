import type { RuleSet } from './backtest/types';

/**
 * Default rule set = the live Stack Alpha scanner + autopilot config, so the backtest
 * validates our *real* strategy rather than a toy. Entry filters are the established-only
 * posture (24h–7d, 800+ holders, top-10 ≤20%); exits mirror the autopilot
 * (2x take-profit full exit, 25% stop, 25% trailing).
 */
export const DEFAULT_RULESET: RuleSet = {
  minAgeMinutes: 1440, // 24h — no fresh launches
  maxAgeHours: 168, // 7 days
  minLiquidityUsd: 12000,
  minVolume24hUsd: 5000,
  minHolders: 800,
  maxTop10Pct: 20,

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
