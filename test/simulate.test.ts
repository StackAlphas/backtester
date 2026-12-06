import { describe, it, expect } from 'vitest';
import { simulateCall, type CallInput } from '@/lib/backtest/simulate';
import { DEFAULT_RULESET } from '@/lib/ruleset';
import type { Candle } from '@/lib/coingecko/onchain';
import type { RuleSet } from '@/lib/backtest/types';

const ENTRY_TS = 1_000_000;
const call = (over: Partial<CallInput> = {}): CallInput => ({
  id: 1,
  symbol: 'TEST',
  tokenAddress: 'tok',
  poolAddress: 'pool',
  entryTs: ENTRY_TS,
  entryPrice: 1,
  entryLiquidityUsd: 1e12, // deep pool => negligible slippage, sellable
  ...over,
});

// Rules with costs zeroed so gross≈realized and branch assertions are exact.
const rules = (over: Partial<RuleSet> = {}): RuleSet => ({
  ...DEFAULT_RULESET,
  swapFeeBps: 0,
  fixedFeeUsd: 0,
  tpPct: 100, // 2x
  slPct: 25, // -> 0.75
  trailPct: 25,
  maxHoldDays: 14,
  tradeUsd: 20,
  ...over,
});

const candle = (over: Partial<Candle>): Candle => ({
  ts: ENTRY_TS + 3600,
  open: 1,
  high: 1,
  low: 1,
  close: 1,
  volumeUsd: 1e12, // deep, liquid exit window unless a test overrides it
  ...over,
});

describe('simulateCall exit branches', () => {
  it('take_profit: full exit at the TP price', () => {
    // low stays above the within-candle trailing level (2 * 0.75 = 1.5) so TP wins.
    const r = simulateCall(call(), [candle({ open: 1.6, high: 2, low: 1.6, close: 1.95 })], rules());
    expect(r.exitReason).toBe('take_profit');
    expect(r.exitPrice).toBe(2);
    expect(r.sellable).toBe(true);
    expect(r.realizedMultiple).toBeCloseTo(2, 3);
    expect(r.pnlUsd).toBeCloseTo(20, 3);
  });

  it('stop_loss: exits at the stop level', () => {
    const r = simulateCall(call(), [candle({ open: 0.9, high: 0.95, low: 0.7, close: 0.72 })], rules());
    expect(r.exitReason).toBe('stop_loss');
    expect(r.exitPrice).toBe(0.75);
    expect(r.realizedMultiple).toBeLessThan(1);
  });

  it('trailing_stop: exits on a drop from the running peak before the hard stop', () => {
    const cs: Candle[] = [
      candle({ ts: ENTRY_TS + 3600, open: 1, high: 2, low: 1.9, close: 1.95 }), // peak -> 2
      candle({ ts: ENTRY_TS + 7200, open: 1.9, high: 2, low: 1.4, close: 1.45 }), // trail 1.5 hit
    ];
    const r = simulateCall(call(), cs, rules({ tpPct: 300, slPct: 90 }));
    expect(r.exitReason).toBe('trailing_stop');
    expect(r.exitPrice).toBe(1.5);
  });

  it('unresolved: marks to last close when nothing triggers', () => {
    const r = simulateCall(call(), [candle({ open: 1, high: 1.1, low: 0.95, close: 1.05 })], rules());
    expect(r.exitReason).toBe('unresolved');
    expect(r.exitPrice).toBe(1.05);
  });

  it('no data: returns unresolved with a note and no PnL', () => {
    const r = simulateCall(call(), [], rules());
    expect(r.exitReason).toBe('unresolved');
    expect(r.candles).toBe(0);
    expect(r.realizedMultiple).toBe(1);
    expect(r.pnlUsd).toBe(0);
    expect(r.note).toMatch(/no Coingecko OHLCV/i);
  });

  // E1 fix: a paper "winner" whose exit window has ~no volume (dead/rugged pool) is unsellable
  // and recovers ~0 — the survivorship case that was previously unreachable.
  it('rug: a paper winner with no exit volume cannot be sold (recovers ~0)', () => {
    const r = simulateCall(
      call({ entryLiquidityUsd: 1e6 }),
      [candle({ open: 1, high: 3, low: 1, close: 2.5, volumeUsd: 0 })], // dead exit window
      rules({ tpPct: 999, slPct: 99, trailPct: 99, rugRecoveryFactor: 0 })
    );
    expect(r.paperPeakMultiple).toBeGreaterThanOrEqual(2); // looked like a 3x on the chart
    expect(r.sellable).toBe(false);
    expect(r.exitReason).toBe('rug');
    expect(r.realizedMultiple).toBeCloseTo(0, 3);
  });

  it('a liquid exit window keeps a drawdown sellable (volume cap does not over-flag)', () => {
    const r = simulateCall(
      call({ entryLiquidityUsd: 1e6 }),
      [candle({ open: 1, high: 1, low: 0.5, close: 0.6, volumeUsd: 1e9 })],
      rules({ tpPct: 999, slPct: 99, trailPct: 99 })
    );
    expect(r.sellable).toBe(true);
    expect(r.exitReason).not.toBe('rug');
  });
});
