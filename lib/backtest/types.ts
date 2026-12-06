export interface RuleSet {
  minAgeMinutes: number;
  maxAgeHours: number;
  minLiquidityUsd: number;
  minVolume24hUsd: number;
  minHolders: number;
  maxTop10Pct: number;
  tpPct: number;
  slPct: number;
  trailPct: number;
  maxHoldDays: number;
  tradeUsd: number;
  swapFeeBps: number;
  fixedFeeUsd: number;
  rugRecoveryFactor: number;
}

export type ExitReason = 'take_profit' | 'stop_loss' | 'trailing_stop' | 'rug' | 'unresolved';

export interface TradeResult {
  id: number;
  symbol: string | null;
  tokenAddress: string;
  poolAddress: string;
  entryTs: number;
  entryPrice: number;
  exitTs: number | null;
  exitPrice: number | null;
  exitReason: ExitReason;
  paperPeakMultiple: number;
  grossMultiple: number;
  realizedMultiple: number;
  feeUsd: number;
  slippageUsd: number;
  pnlUsd: number;
  sellable: boolean;
  candles: number;
  note?: string;
}

export interface BacktestReport {
  ruleSet: RuleSet;
  universe: {
    totalCandidatesLogged: number;
    calls: number;
    rejected: number;
  };
  ran: number;
  resolved: number;
  skippedNoData: number;
  winRate: number;
  medianRealized: number;
  meanRealized: number;
  totalPnlUsd: number;
  maxDrawdownPct: number;
  avgFeeUsd: number;
  avgSlippageUsd: number;
  meanPaperPeak: number;
  meanRealizedMultiple: number;
  survivorshipDelta: number;
  unsellableWinners: number;
  percentiles: { p10: number; p25: number; p50: number; p75: number; p90: number };
  entryFunnel: { filter: string; dropped: number }[];
  consideredCalls: number;
  passedFilters: number;
  trades: TradeResult[];
  generatedAt: string;
  dataSource: string;
}
