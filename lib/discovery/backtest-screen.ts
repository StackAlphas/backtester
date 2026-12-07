import { coingecko, type TokenFeed } from '../coingecko/onchain';
import { runBacktest } from '../backtest/universe';
import { buildSource } from '../backtest/request';
import { mergeRuleSet } from '../ruleset';

// The "Balanced" moderate strategy we screen with, over a recent window.
const STRATEGY = { tpPct: 100, slPct: 25, trailPct: 40, maxHoldDays: 14 };
const WINDOW_DAYS = 14;
const PASS_THRESHOLD = 1.1; // realized multiple that counts as a real profit after honest costs
const TTL_MS = 5 * 60 * 1000;

export interface PassedToken {
  symbol: string;
  mint: string;
  poolAddress: string;
  realizedMultiple: number;
  paperPeakMultiple: number;
  exitReason: string;
  sellable: boolean;
  candles: number;
}

export interface BacktestScreen {
  generatedAt: string;
  scanned: number;
  passed: PassedToken[];
  strategy: typeof STRATEGY;
  windowDays: number;
  threshold: number;
  dataSource: string;
}

let cache: { at: number; data: BacktestScreen } | null = null;

export async function screenBacktested(force = false): Promise<BacktestScreen> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.data;

  const feeds: TokenFeed[] = ['trending', 'top', 'new', 'stocks'];
  const seen = new Map<string, string>();
  for (const f of feeds) {
    if (seen.size >= 40) break;
    try {
      const rows = await coingecko.tokenList(f, 1, 60_000);
      for (const r of rows) if (r.mint && !seen.has(r.mint)) seen.set(r.mint, r.symbol);
    } catch {}
  }
  const items = [...seen.entries()].slice(0, 36).map(([mint, symbol]) => ({ mint, symbol }));

  // Exit rules = the moderate strategy; entry filters opened so every candidate is actually simulated
  // (we judge on the honest backtest result, not on pre-filters).
  const rules = mergeRuleSet({
    ...STRATEGY,
    tradeUsd: 50,
    minLiquidityUsd: 0,
    minVolume24hUsd: 0,
    minHolders: 0,
    maxTop10Pct: 100,
    minAgeMinutes: 0,
    maxAgeHours: 1e9,
  });

  const report = await runBacktest({ rules, source: buildSource({ kind: 'token-list', items }), limit: items.length, concurrency: 6 });

  const passed: PassedToken[] = report.trades
    .filter((t) => t.candles > 0 && t.sellable && t.realizedMultiple >= PASS_THRESHOLD)
    .sort((a, b) => b.realizedMultiple - a.realizedMultiple)
    .slice(0, 10)
    .map((t) => ({
      symbol: t.symbol ?? t.tokenAddress.slice(0, 6),
      mint: t.tokenAddress,
      poolAddress: t.poolAddress,
      realizedMultiple: t.realizedMultiple,
      paperPeakMultiple: t.paperPeakMultiple,
      exitReason: t.exitReason,
      sellable: t.sellable,
      candles: t.candles,
    }));

  const data: BacktestScreen = {
    generatedAt: new Date().toISOString(),
    scanned: report.trades.length,
    passed,
    strategy: STRATEGY,
    windowDays: WINDOW_DAYS,
    threshold: PASS_THRESHOLD,
    dataSource: 'Coingecko onchain (live) · Balanced-strategy backtest',
  };
  cache = { at: Date.now(), data };
  return data;
}
