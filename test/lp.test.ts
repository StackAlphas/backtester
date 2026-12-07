import { describe, it, expect } from 'vitest';
import { impermanentLossPct, feeAprPct, feeRateForDex } from '@/lib/lp/planner';

describe('impermanentLossPct', () => {
  it('is 0 when the price is unchanged', () => {
    expect(impermanentLossPct(1)).toBeCloseTo(0, 10);
  });

  it('is ~-20% for a 4x move (and symmetric for a 0.25x move)', () => {
    expect(impermanentLossPct(4)).toBeCloseTo(-20, 6);
    expect(impermanentLossPct(0.25)).toBeCloseTo(-20, 6);
  });

  it('is always a loss (<= 0) for any positive ratio', () => {
    for (const r of [0.1, 0.5, 1.5, 2, 10]) expect(impermanentLossPct(r)).toBeLessThanOrEqual(0);
  });
});

describe('feeAprPct', () => {
  it('annualizes daily fees over liquidity', () => {
    expect(feeAprPct(10_000, 100_000, 0.25)).toBeCloseTo(9.125, 3);
  });
  it('is 0 when liquidity is unknown', () => {
    expect(feeAprPct(10_000, 0, 0.25)).toBe(0);
  });
});

describe('feeRateForDex', () => {
  it('maps known DEXes and defaults otherwise', () => {
    expect(feeRateForDex('raydium')).toBe(0.25);
    expect(feeRateForDex('Orca Whirlpool')).toBe(0.3);
    expect(feeRateForDex('something-else')).toBe(0.25);
  });
});
