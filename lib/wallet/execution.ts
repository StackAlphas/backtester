import { coingecko } from '../coingecko/onchain';

export interface ExecTrade {
  ts: number;
  kind: 'buy' | 'sell';
  tokenAddress: string;
  dex: string;
  fillPriceUsd: number;
  marketPriceUsd: number;
  slippageBps: number;
  hiddenCostUsd: number;
  volumeUsd: number;
}

export interface ExecReport {
  wallet: string;
  analyzed: number;
  priced: number;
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
    }
    if (!(marketPriceUsd > 0)) continue;

    const slipFrac =
      t.kind === 'buy'
        ? (t.fillPriceUsd - marketPriceUsd) / marketPriceUsd
        : (marketPriceUsd - t.fillPriceUsd) / marketPriceUsd;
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
