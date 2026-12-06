import type { Candle } from '../coingecko/onchain';
import { exitLiquidity, priceImpact } from './fills';
import type { ExitReason, RuleSet, TradeResult } from './types';

export interface CallInput {
  id: number;
  symbol: string | null;
  tokenAddress: string;
  poolAddress: string;
  entryTs: number;
  entryPrice: number;
  entryLiquidityUsd: number;
  volume24hUsd?: number;
  holderCount?: number;
  top10Pct?: number;
  ageHoursAtEntry?: number;
}

const SELLABLE_IMPACT_CEILING = 0.9;

export function simulateCall(call: CallInput, candlesAll: Candle[], rules: RuleSet): TradeResult {
  const { entryPrice, entryTs, entryLiquidityUsd } = call;
  const horizon = entryTs + rules.maxHoldDays * 86_400;
  const candles = candlesAll.filter((c) => c.ts >= entryTs && c.ts <= horizon);

  const base = {
    id: call.id,
    symbol: call.symbol,
    tokenAddress: call.tokenAddress,
    poolAddress: call.poolAddress,
    entryTs,
    entryPrice,
    candles: candles.length,
  };

  if (candles.length === 0 || entryPrice <= 0) {
    return {
      ...base,
      exitTs: null,
      exitPrice: null,
      exitReason: 'unresolved',
      paperPeakMultiple: 1,
      grossMultiple: 1,
      realizedMultiple: 1,
      feeUsd: 0,
      slippageUsd: 0,
      pnlUsd: 0,
      sellable: false,
      note: candles.length === 0 ? 'no Coingecko OHLCV in window' : 'invalid entry price',
    };
  }

  const tpPrice = entryPrice * (1 + rules.tpPct / 100);
  const slPrice = entryPrice * (1 - rules.slPct / 100);

  let peakHigh = entryPrice;
  let paperPeak = entryPrice;
  let exitPrice = candles[candles.length - 1].close;
  let exitTs: number | null = candles[candles.length - 1].ts;
  let reason: ExitReason = 'unresolved';

  for (const c of candles) {
    paperPeak = Math.max(paperPeak, c.high);
    const newPeak = Math.max(peakHigh, c.high);
    const trailPrice = newPeak * (1 - rules.trailPct / 100);
    const stopLevel = Math.max(slPrice, trailPrice);
    const hitStop = c.low <= stopLevel;
    const hitTp = c.high >= tpPrice;

    if (hitStop) {
      exitPrice = Math.min(stopLevel, c.open > 0 ? c.open : stopLevel);
      exitTs = c.ts;
      reason = stopLevel === trailPrice && trailPrice > slPrice ? 'trailing_stop' : 'stop_loss';
      break;
    }
    if (hitTp) {
      exitPrice = tpPrice;
      exitTs = c.ts;
      reason = 'take_profit';
      break;
    }
    peakHigh = newPeak;
  }

  const paperPeakMultiple = paperPeak / entryPrice;
  const grossMultiple = exitPrice / entryPrice;

  const entryFee = rules.tradeUsd * (rules.swapFeeBps / 10_000) + rules.fixedFeeUsd;
  // Unknown entry liquidity: don't fabricate entry slippage (flagged via liquidityUnknown below).
  const entrySlipUsd = entryLiquidityUsd > 0 ? rules.tradeUsd * priceImpact(rules.tradeUsd, entryLiquidityUsd) : 0;
  const tokensValueAtEntry = rules.tradeUsd - entryFee - entrySlipUsd;

  const exitVal = tokensValueAtEntry * grossMultiple;
  const EXIT_VOL_WINDOW_SEC = 6 * 3600;
  const exitWindowVolumeUsd = candles
    .filter((c) => c.ts <= (exitTs ?? 0) && c.ts > (exitTs ?? 0) - EXIT_VOL_WINDOW_SEC)
    .reduce((s, c) => s + (c.volumeUsd || 0), 0);
  const exLiq = exitLiquidity(entryLiquidityUsd, entryPrice, exitPrice, exitWindowVolumeUsd);
  const exitSlipFrac = priceImpact(exitVal, exLiq);
  const sellable = exitSlipFrac < SELLABLE_IMPACT_CEILING && exitVal > 0;
  const liquidityUnknown = !(entryLiquidityUsd > 0);

  let proceeds: number;
  let exitFee = 0;
  let exitSlipUsd: number;
  if (sellable) {
    exitFee = exitVal * (rules.swapFeeBps / 10_000) + rules.fixedFeeUsd;
    exitSlipUsd = exitVal * exitSlipFrac;
    proceeds = exitVal - exitFee - exitSlipUsd;
  } else {
    reason = 'rug';
    exitSlipUsd = exitVal * (1 - rules.rugRecoveryFactor);
    proceeds = exitVal * rules.rugRecoveryFactor;
  }

  const pnlUsd = proceeds - rules.tradeUsd;
  const realizedMultiple = proceeds / rules.tradeUsd;

  return {
    ...base,
    exitTs,
    exitPrice,
    exitReason: reason,
    paperPeakMultiple,
    grossMultiple,
    realizedMultiple,
    feeUsd: entryFee + exitFee,
    slippageUsd: entrySlipUsd + exitSlipUsd,
    pnlUsd,
    sellable,
    note: liquidityUnknown ? 'entry liquidity unknown: slippage not modeled' : undefined,
  };
}
