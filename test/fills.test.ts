import { describe, it, expect } from 'vitest';
import { priceImpact, exitLiquidity, sideCost } from '@/lib/backtest/fills';
import { DEFAULT_RULESET } from '@/lib/ruleset';

describe('priceImpact', () => {
  it('is 0 for a zero-size trade', () => {
    expect(priceImpact(0, 1_000_000)).toBe(0);
  });

  it('is in [0,1) and rises with trade size', () => {
    const small = priceImpact(100, 1_000_000);
    const big = priceImpact(100_000, 1_000_000);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(big);
    expect(big).toBeLessThan(1);
  });

  it('approaches 1 when the trade dwarfs a tiny pool', () => {
    expect(priceImpact(1_000_000, 1)).toBeGreaterThan(0.9);
  });
});

describe('exitLiquidity', () => {
  it('scales with price (a pump deepens the pool, a dump drains it)', () => {
    expect(exitLiquidity(1000, 1, 2)).toBe(2000);
    expect(exitLiquidity(1000, 1, 0.5)).toBe(500);
  });

  it('falls back to entry liquidity for a non-positive entry price', () => {
    expect(exitLiquidity(1000, 0, 5)).toBe(1000);
  });
});

describe('sideCost', () => {
  it('charges fee + slippage for one side', () => {
    const { feeUsd, slippageUsd } = sideCost(100, 1_000_000, { ...DEFAULT_RULESET, swapFeeBps: 100, fixedFeeUsd: 0.1 });
    expect(feeUsd).toBeCloseTo(100 * 0.01 + 0.1, 6);
    expect(slippageUsd).toBeGreaterThan(0);
  });
});
