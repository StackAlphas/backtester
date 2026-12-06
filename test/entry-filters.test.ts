import { describe, it, expect } from 'vitest';
import { applyEntryFilters } from '@/lib/backtest/entry-filters';
import { DEFAULT_RULESET } from '@/lib/ruleset';
import type { CallInput } from '@/lib/backtest/simulate';
import type { RuleSet } from '@/lib/backtest/types';

const call = (over: Partial<CallInput>): CallInput => ({
  id: 1, symbol: 'T', tokenAddress: 't', poolAddress: 'p',
  entryTs: 1000, entryPrice: 1, entryLiquidityUsd: 50_000, ...over,
});
const rules = (over: Partial<RuleSet>): RuleSet => ({ ...DEFAULT_RULESET, ...over });

describe('applyEntryFilters', () => {
  it('drops calls below a liquidity floor and records the funnel', () => {
    const calls = [call({ id: 1, entryLiquidityUsd: 50_000 }), call({ id: 2, entryLiquidityUsd: 5_000 })];
    const { survivors, funnel, considered } = applyEntryFilters(calls, rules({ minLiquidityUsd: 12_000 }));
    expect(considered).toBe(2);
    expect(survivors.map((c) => c.id)).toEqual([1]);
    expect(funnel.find((f) => f.filter.includes('Liquidity'))?.dropped).toBe(1);
  });

  it('keeps calls whose metric is unknown (≤0 / missing) instead of excluding them', () => {
    const calls = [call({ id: 1, holderCount: 0 }), call({ id: 2, holderCount: 1200 }), call({ id: 3, holderCount: 100 })];
    const { survivors } = applyEntryFilters(calls, rules({ minHolders: 800 }));
    // id1 unknown (kept), id2 passes, id3 below min (dropped)
    expect(survivors.map((c) => c.id).sort()).toEqual([1, 2]);
  });

  it('applies a top-10 concentration cap, keeping unknowns', () => {
    const calls = [call({ id: 1, top10Pct: 0 }), call({ id: 2, top10Pct: 15 }), call({ id: 3, top10Pct: 45 })];
    const { survivors } = applyEntryFilters(calls, rules({ maxTop10Pct: 20 }));
    expect(survivors.map((c) => c.id).sort()).toEqual([1, 2]);
  });

  it('adds no funnel stages when all entry gates are off', () => {
    const calls = [call({ id: 1 }), call({ id: 2 })];
    const { survivors, funnel } = applyEntryFilters(calls, rules({ minLiquidityUsd: 0, minVolume24hUsd: 0, minHolders: 0, maxTop10Pct: 100, minAgeMinutes: 0, maxAgeHours: 999999 }));
    expect(survivors).toHaveLength(2);
    expect(funnel).toHaveLength(0);
  });
});
