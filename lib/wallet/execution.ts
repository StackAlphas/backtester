import { coingecko } from '../coingecko/onchain';

/**
 * Execution-quality report: for a wallet's real swaps, compare each fill to the pool's market
 * price just before the trade and total the hidden cost of slippage. Reuses the same honesty lens
 * as the backtester — the price you got vs the price that was there. The market reference is the
 * close of the pool's hour candle immediately before the fill (pre-trade, so the fill itself
 * doesn't bias it). Bounded to the most recent trades to keep it cheap; OHLCV is cached.
 */

export interface ExecTrade {
  ts: number;
  kind: 'buy' | 'sell';
  tokenAddress: string;
  dex: string;
  fillPriceUsd: number;
  marketPriceUsd: number;
  slippageBps: number; // adverse (+) means worse than market
  hiddenCostUsd: number; // adverse slippage × volume (cost only)
  volumeUsd: number;
}

export interface ExecReport {
  wallet: string;
  analyzed: number; // trades considered
  priced: number; // trades with a market reference
  totalVolumeUsd: number;
  totalHiddenCostUsd: number;
  avgSlippageBps: number;
  trades: ExecTrade[];
  generatedAt: string;
  dataSource: string;
}

export async function walletExecution(wallet: string, max = 30): Promise<ExecReport> {
  const all = await coingecko.walletTrades(wallet);
  const slice = all.filter((t) => !t.isAnomalous).slice(0, max);

  const trades: ExecTrade[] = [];
  for (const t of slice) {
    // Market reference = typical price of the candle covering the fill moment (minute, else hour).
    // This measures execution slippage, not the momentum a stale prior-close would show.
    let marketPriceUsd = 0;
    const typical = (c: { high: number; low: number; close: number }) => (c.high + c.low + c.close) / 3;
    try {
      const mins = await coingecko.ohlcv(t.poolAddress, 'minute', { before: t.ts + 60, limit: 5 });
      const mc = [...mins].reverse().find((c) => c.ts <= t.ts && t.ts < c.ts + 60);
      if (mc) marketPriceUsd = typical(mc);
      if (!(marketPriceUsd > 0)) {
        const hrs = await coingecko.ohlcv(t.poolAddress, 'hour', { before: t.ts + 3600, limit: 3 });
        const hc = [...hrs].reverse().find((c) => c.ts <= t.ts && t.ts < c.ts + 3600);
        if (hc) marketPriceUsd = typical(hc);
      }
    } catch {
      /* skip unpriceable */
    }
    if (!(marketPriceUsd > 0)) continue;

    const slipFrac =
      t.kind === 'buy'
        ? (t.fillPriceUsd - marketPriceUsd) / marketPriceUsd // paid above market = bad
        : (marketPriceUsd - t.fillPriceUsd) / marketPriceUsd; // sold below market = bad
    trades.push({
      ts: t.ts,
      kind: t.kind,
      tokenAddress: t.tokenAddress,
      dex: t.dex,
      fillPriceUsd: t.fillPriceUsd,
      marketPriceUsd,
      slippageBps: slipFrac * 10_000,
      hiddenCostUsd: Math.max(0, slipFrac) * t.volumeUsd,
      volumeUsd: t.volumeUsd,
    });
  }

  const totalVolumeUsd = trades.reduce((s, t) => s + t.volumeUsd, 0);
  const totalHiddenCostUsd = trades.reduce((s, t) => s + t.hiddenCostUsd, 0);
  const avgSlippageBps = trades.length ? trades.reduce((s, t) => s + t.slippageBps, 0) / trades.length : 0;

  return {
    wallet,
    analyzed: slice.length,
    priced: trades.length,
    totalVolumeUsd,
    totalHiddenCostUsd,
    avgSlippageBps,
    trades: trades.sort((a, b) => b.hiddenCostUsd - a.hiddenCostUsd),
    generatedAt: new Date().toISOString(),
    dataSource: 'Coingecko onchain wallet trades + pool OHLCV',
  };
}
