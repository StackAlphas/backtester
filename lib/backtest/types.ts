/** Core types for the backtester. All money is USD unless stated. */

export interface RuleSet {
  // Entry filters (documented; recorded mode uses the real alert time, so these are
  // shown for transparency and used by the Coingecko-rebuilt universe mode).
  minAgeMinutes: number;
  maxAgeHours: number;
  minLiquidityUsd: number;
  minVolume24hUsd: number;
  minHolders: number;
  maxTop10Pct: number;
  // Exit rules (mirror the live autopilot engine).
  tpPct: number; // take-profit: +tpPct% over entry (100 => 2x). Full exit.
  slPct: number; // stop-loss: -slPct% from entry.
  trailPct: number; // trailing stop: exit on trailPct% drop from the running peak.
  maxHoldDays: number; // if nothing triggers, close as "unresolved" at last close.
  // Fill model (the honesty layer). All assumptions explicit.
  tradeUsd: number; // notional per trade.
  swapFeeBps: number; // round-trip DEX/agg fee in basis points (applied per side / 2).
  fixedFeeUsd: number; // priority + network fee per trade (two sides => 2x).
  rugRecoveryFactor: number; // fraction of value recoverable on a rug/catastrophic exit (0 = honeypot).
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
  // Multiples.
  paperPeakMultiple: number; // best high / entry over the hold window (naive backtest claim).
  grossMultiple: number; // exit / entry before costs.
  realizedMultiple: number; // after fees + slippage + sellability haircut.
  // Costs (USD, on tradeUsd notional).
  feeUsd: number;
  slippageUsd: number;
  pnlUsd: number;
  sellable: boolean; // false => couldn't realistically exit (dead/illiquid at exit).
  candles: number; // how many OHLCV candles were available (0 => no Coingecko history).
  note?: string;
}

export interface BacktestReport {
  ruleSet: RuleSet;
  universe: {
    totalCandidatesLogged: number;
    calls: number;
    rejected: number;
  };
  ran: number; // calls actually simulated (may be capped by `limit`).
  resolved: number; // trades with a real entry + exit on Coingecko data.
  skippedNoData: number; // calls with no Coingecko OHLCV history.
  // Headline metrics (on resolved trades).
  winRate: number; // share with realizedMultiple > 1.
  medianRealized: number;
  meanRealized: number;
  totalPnlUsd: number;
  maxDrawdownPct: number;
  avgFeeUsd: number;
  avgSlippageUsd: number;
  // The story.
  meanPaperPeak: number; // what a naive backtest would brag about.
  meanRealizedMultiple: number;
  survivorshipDelta: number; // meanPaperPeak - meanRealizedMultiple.
  unsellableWinners: number; // "winners" on paper that couldn't actually be sold.
  percentiles: { p10: number; p25: number; p50: number; p75: number; p90: number }; // realized multiple spread.
  // Entry-rule survivorship funnel.
  entryFunnel: { filter: string; dropped: number }[];
  consideredCalls: number; // universe before entry filters.
  passedFilters: number; // calls that passed entry filters (may exceed `ran` if limited).
  trades: TradeResult[];
  generatedAt: string;
  dataSource: string;
}
