import type { CallInput } from './simulate';
import type { RuleSet } from './types';

/**
 * Entry-rule selection + survivorship funnel. Applies the ruleset's entry filters to the universe
 * and records how many candidates each filter removed. A metric that is unknown (undefined or ≤0 —
 * common for fresh launches where holder/age data is missing) is NOT excluded; it's kept and
 * labelled by omission, so we never silently drop a call for lacking data.
 */

export interface FunnelStage {
  filter: string;
  dropped: number;
}

export interface FilterResult {
  survivors: CallInput[];
  funnel: FunnelStage[];
  considered: number;
}

const known = (v: number | undefined): v is number => v != null && v > 0;

export function applyEntryFilters(calls: CallInput[], rules: RuleSet): FilterResult {
  const funnel: FunnelStage[] = [];
  let s = calls;
  const stage = (filter: string, keep: (c: CallInput) => boolean) => {
    const before = s.length;
    s = s.filter(keep);
    funnel.push({ filter, dropped: before - s.length });
  };

  if (rules.minLiquidityUsd > 0)
    stage(`Liquidity ≥ $${rules.minLiquidityUsd.toLocaleString()}`, (c) => !known(c.entryLiquidityUsd) || c.entryLiquidityUsd >= rules.minLiquidityUsd);
  if (rules.minVolume24hUsd > 0)
    stage(`24h volume ≥ $${rules.minVolume24hUsd.toLocaleString()}`, (c) => !known(c.volume24hUsd) || c.volume24hUsd >= rules.minVolume24hUsd);
  if (rules.minHolders > 0)
    stage(`Holders ≥ ${rules.minHolders.toLocaleString()}`, (c) => !known(c.holderCount) || c.holderCount >= rules.minHolders);
  if (rules.maxTop10Pct < 100)
    stage(`Top-10 ≤ ${rules.maxTop10Pct}%`, (c) => !known(c.top10Pct) || c.top10Pct <= rules.maxTop10Pct);
  if (rules.minAgeMinutes > 0)
    stage(`Age ≥ ${(rules.minAgeMinutes / 60).toFixed(0)}h`, (c) => !known(c.ageHoursAtEntry) || c.ageHoursAtEntry >= rules.minAgeMinutes / 60);
  if (rules.maxAgeHours > 0 && rules.maxAgeHours < 100_000)
    stage(`Age ≤ ${rules.maxAgeHours}h`, (c) => !known(c.ageHoursAtEntry) || c.ageHoursAtEntry <= rules.maxAgeHours);

  return { survivors: s, funnel, considered: calls.length };
}
