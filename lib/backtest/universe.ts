import 'server-only';
import snapshot from '@/data/recorded-calls.json';
import { coingecko, type Candle } from '../coingecko/onchain';
import { buildReport } from './report';
import { simulateCall, type CallInput } from './simulate';
import type { BacktestReport, RuleSet } from './types';

interface RawCall {
  id: number;
  symbol: string | null;
  tokenAddress: string;
  poolAddress: string | null;
  alertedAt: string | null;
  priceAtAlert: number | null;
  liquidityUsd: number;
  peakMultiple: number;
}

const HOUR = 3600;
const ohlcvCache = new Map<string, Candle[]>();

/** The recorded CALLS (have alert time + entry price + pool). */
export function recordedCalls(): CallInput[] {
  const calls = (snapshot as any).calls as RawCall[];
  return calls
    .filter((c) => c.poolAddress && c.alertedAt && c.priceAtAlert && c.priceAtAlert > 0)
    .map((c) => ({
      id: c.id,
      symbol: c.symbol,
      tokenAddress: c.tokenAddress,
      poolAddress: c.poolAddress as string,
      entryTs: Math.floor(new Date(c.alertedAt as string).getTime() / 1000),
      entryPrice: c.priceAtAlert as number,
      entryLiquidityUsd: c.liquidityUsd,
    }));
}

export function universeStats() {
  const u = (snapshot as any).universe;
  return {
    totalCandidatesLogged: Number(u.totalCandidatesLogged),
    calls: Number(u.calls),
    rejected: Number(u.rejected),
  };
}

async function fetchWindow(call: CallInput, rules: RuleSet): Promise<Candle[]> {
  const key = `${call.poolAddress}:${rules.maxHoldDays}:${call.entryTs}`;
  const cached = ohlcvCache.get(key);
  if (cached) return cached;
  const horizon = call.entryTs + rules.maxHoldDays * 86_400 + HOUR;
  const hours = Math.ceil((horizon - call.entryTs) / HOUR) + 2;
  const candles = await coingecko.ohlcv(call.poolAddress, 'hour', {
    before: horizon,
    limit: Math.min(1000, hours),
  });
  ohlcvCache.set(key, candles);
  return candles;
}

/** Run a small concurrency pool over an async mapper. */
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
  limit?: number; // cap number of calls simulated (fast dev runs)
  offset?: number;
  concurrency?: number;
}

export async function runBacktest(opts: RunOptions): Promise<BacktestReport> {
  const { rules } = opts;
  const all = recordedCalls();
  const slice = all.slice(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? all.length));

  const trades = await mapPool(slice, opts.concurrency ?? 5, async (call) => {
    try {
      const candles = await fetchWindow(call, rules);
      return simulateCall(call, candles, rules);
    } catch {
      return simulateCall(call, [], rules); // treated as no-data/unresolved
    }
  });

  return buildReport(
    trades,
    rules,
    universeStats(),
    `Coingecko onchain OHLCV · ${(snapshot as any).source}`
  );
}
