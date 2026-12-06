import { coingecko, type Candle } from '../coingecko/onchain';
import { buildReport } from './report';
import { simulateCall, type CallInput } from './simulate';
import { applyEntryFilters } from './entry-filters';
import { recordedSnapshotSource } from './sources/recorded-snapshot';
import type { UniverseSource } from './sources/types';
import type { BacktestReport, RuleSet } from './types';

const HOUR = 3600;
const MINUTE_WINDOW_HOURS = 16;
const ohlcvCache = new Map<string, Candle[]>();

async function fetchWindow(call: CallInput, rules: RuleSet): Promise<Candle[]> {
  const key = `${call.poolAddress}:${rules.maxHoldDays}:${call.entryTs}`;
  const cached = ohlcvCache.get(key);
  if (cached) return cached;

  const horizon = call.entryTs + rules.maxHoldDays * 86_400 + HOUR;
  const hours = Math.ceil((horizon - call.entryTs) / HOUR) + 2;
  const minuteHorizon = Math.min(horizon, call.entryTs + MINUTE_WINDOW_HOURS * HOUR);

  const [hourly, minute] = await Promise.all([
    coingecko.ohlcv(call.poolAddress, 'hour', { before: horizon, limit: Math.min(1000, hours) }),
    coingecko
      .ohlcv(call.poolAddress, 'minute', { before: minuteHorizon, limit: 1000 })
      .catch(() => [] as Candle[]),
  ]);

  const minuteEarly = minute.filter((c) => c.ts >= call.entryTs && c.ts < minuteHorizon);
  const early =
    minuteEarly.length > 0
      ? minuteEarly
      : hourly.filter((c) => c.ts >= call.entryTs && c.ts < minuteHorizon);
  const late = hourly.filter((c) => c.ts >= minuteHorizon);
  const stitched = [...early, ...late].sort((a, b) => a.ts - b.ts);

  ohlcvCache.set(key, stitched);
  return stitched;
}

async function mapPool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export interface RunOptions {
  rules: RuleSet;
  source?: UniverseSource;
  limit?: number;
  offset?: number;
  concurrency?: number;
}

export async function runBacktest(opts: RunOptions): Promise<BacktestReport> {
  const { rules } = opts;
  const source = opts.source ?? recordedSnapshotSource;
  const meta = source.describe();

  const all = await source.calls({});
  const { survivors, funnel, considered } = applyEntryFilters(all, rules);
  const start = opts.offset ?? 0;
  const slice = survivors.slice(start, opts.limit != null ? start + opts.limit : undefined);

  const trades = await mapPool(slice, opts.concurrency ?? 5, async (call) => {
    try {
      const candles = await fetchWindow(call, rules);
      return simulateCall(call, candles, rules);
    } catch {
      return simulateCall(call, [], rules);
    }
  });

  return buildReport(
    trades,
    rules,
    {
      totalCandidatesLogged: meta.totalCandidatesLogged,
      calls: meta.calls,
      rejected: meta.rejected,
    },
    meta.dataSource,
    { funnel, considered, passed: survivors.length }
  );
}
