import { describe, it, expect } from 'vitest';
import { RecordedSnapshotSource } from '@/lib/backtest/sources/recorded-snapshot';

/**
 * Golden guard for the UniverseSource refactor: the built-in snapshot source must keep
 * producing exactly the calls the engine saw before the refactor. Deterministic (no network).
 */
describe('RecordedSnapshotSource', () => {
  const src = new RecordedSnapshotSource();

  it('exposes stable universe metadata', () => {
    const meta = src.describe();
    expect(meta.id).toBe('snapshot');
    expect(meta.totalCandidatesLogged).toBe(124532);
    expect(meta.calls).toBe(372);
    expect(meta.rejected).toBe(124083);
    expect(meta.dataSource).toContain('Coingecko');
  });

  it('maps all usable recorded calls', async () => {
    const calls = await src.calls();
    expect(calls).toHaveLength(372);
    for (const c of calls) {
      expect(c.poolAddress).toBeTruthy();
      expect(c.entryPrice).toBeGreaterThan(0);
      expect(c.entryTs).toBeGreaterThan(0);
      expect(Number.isFinite(c.entryTs)).toBe(true);
    }
  });

  it('maps the first call exactly (locks the field mapping)', async () => {
    const [first] = await src.calls({ limit: 1 });
    expect(first.id).toBe(5);
    expect(first.symbol).toBe('DCTY');
    expect(first.entryPrice).toBe(0.013270813937);
    expect(first.entryLiquidityUsd).toBe(149910.73);
    expect(first.poolAddress).toBe('DChXQ4qFPpNPEDfZLNiwvPhrVuuFGfqEDLAAZbiZHUWf');
    expect(first.entryTs).toBe(Math.floor(Date.parse('2026-11-18 21:36:13.253+00') / 1000));
  });

  it('honours limit and offset slicing', async () => {
    const page = await src.calls({ offset: 2, limit: 3 });
    expect(page).toHaveLength(3);
    const all = await src.calls();
    expect(page[0].id).toBe(all[2].id);
  });
});
