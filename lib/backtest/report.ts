import type { BacktestReport, RuleSet, TradeResult } from './types';

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

export function buildReport(
  trades: TradeResult[],
  rules: RuleSet,
  universe: { totalCandidatesLogged: number; calls: number; rejected: number },
  dataSource: string,
  entry?: { funnel: { filter: string; dropped: number }[]; considered: number; passed: number }
): BacktestReport {
  const resolvedTrades = trades.filter((t) => t.exitReason !== 'unresolved' || t.candles > 0);
  const resolved = resolvedTrades.filter((t) => t.candles > 0);
  const skippedNoData = trades.filter((t) => t.candles === 0).length;

  const realized = resolved.map((t) => t.realizedMultiple);
  const wins = resolved.filter((t) => t.realizedMultiple > 1);

  // Max drawdown over the chronological cumulative-PnL curve.
  const chrono = [...resolved].sort((a, b) => a.entryTs - b.entryTs);
  let cum = 0;
  let peak = 0;
  let maxDd = 0;
  for (const t of chrono) {
    cum += t.pnlUsd;
    peak = Math.max(peak, cum);
    maxDd = Math.max(maxDd, peak - cum);
  }
  const deployed = Math.max(resolved.length * rules.tradeUsd, 1);

  const meanPaperPeak = mean(resolved.map((t) => t.paperPeakMultiple));
  const meanRealizedMultiple = mean(realized);
  const unsellableWinners = resolved.filter((t) => t.paperPeakMultiple >= 2 && !t.sellable).length;

  return {
    ruleSet: rules,
    universe,
    ran: trades.length,
    resolved: resolved.length,
    skippedNoData,
    winRate: resolved.length ? wins.length / resolved.length : 0,
    medianRealized: median(realized),
    meanRealized: meanRealizedMultiple,
    totalPnlUsd: resolved.reduce((a, t) => a + t.pnlUsd, 0),
    maxDrawdownPct: (maxDd / deployed) * 100,
    avgFeeUsd: mean(resolved.map((t) => t.feeUsd)),
    avgSlippageUsd: mean(resolved.map((t) => t.slippageUsd)),
    meanPaperPeak,
    meanRealizedMultiple,
    survivorshipDelta: meanPaperPeak - meanRealizedMultiple,
    unsellableWinners,
    percentiles: (() => {
      const s = [...realized].sort((a, b) => a - b);
      return { p10: percentile(s, 0.1), p25: percentile(s, 0.25), p50: percentile(s, 0.5), p75: percentile(s, 0.75), p90: percentile(s, 0.9) };
    })(),
    entryFunnel: entry?.funnel ?? [],
    consideredCalls: entry?.considered ?? trades.length,
    passedFilters: entry?.passed ?? trades.length,
    trades,
    generatedAt: new Date().toISOString(),
    dataSource,
  };
}
