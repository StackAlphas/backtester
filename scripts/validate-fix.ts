/* Validate the fix through the REAL app path at scale: per-feed median realized. */
import fs from 'node:fs';
import { coingecko, type Candle } from '../lib/coingecko/onchain';
import { TokenListSource } from '../lib/backtest/sources/token-list';
import { simulateCall } from '../lib/backtest/simulate';
import { mergeRuleSet } from '../lib/ruleset';
for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const DAY = 86_400, HOUR = 3600, HOLD_D = 14;
async function windowFor(pool: string, entryTs: number): Promise<Candle[]> {
  const horizon = entryTs + HOLD_D * DAY + HOUR;
  const [hourly, minute] = await Promise.all([
    coingecko.ohlcv(pool, 'hour', { before: horizon, limit: Math.min(1000, Math.ceil((horizon - entryTs) / HOUR) + 2) }),
    coingecko.ohlcv(pool, 'minute', { before: Math.min(horizon, entryTs + 16 * HOUR), limit: 1000 }).catch(() => [] as Candle[]),
  ]);
  const mh = Math.min(horizon, entryTs + 16 * HOUR);
  const minEarly = minute.filter((c) => c.ts >= entryTs && c.ts < mh);
  const early = minEarly.length ? minEarly : hourly.filter((c) => c.ts >= entryTs && c.ts < mh);
  return [...early, ...hourly.filter((c) => c.ts >= mh)].sort((a, b) => a.ts - b.ts);
}
const median = (xs: number[]) => xs.length ? [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)] : 0;
(async () => {
  const strategies = [ {tpPct:30,slPct:25,trailPct:40},{tpPct:60,slPct:40,trailPct:60},{tpPct:100,slPct:40,trailPct:60},{tpPct:200,slPct:70,trailPct:90},{tpPct:400,slPct:70,trailPct:99} ];
  for (const feed of ['stocks','top','trending','new'] as const) {
    const rows = await coingecko.tokenList(feed, 1, 60000);
    const tokMedians: number[] = []; const tokBest: number[] = []; let winnable = 0, n = 0, liqUnknown = 0;
    for (const r of rows.slice(0, 12)) {
      const src = new TokenListSource({ items: [{ mint: r.mint, symbol: r.symbol }] });
      const calls = await src.calls(); if (!calls.length) continue;
      const call = calls[0]; const candles = await windowFor(call.poolAddress, call.entryTs);
      if (!candles.length) continue;
      if (!(call.entryLiquidityUsd > 0)) liqUnknown++;
      const rv = strategies.map((s) => simulateCall(call, candles, mergeRuleSet({ ...s, maxHoldDays: HOLD_D, tradeUsd: 50 })).realizedMultiple);
      tokMedians.push(median(rv)); const best = Math.max(...rv); tokBest.push(best); if (best >= 1.02) winnable++; n++;
    }
    console.log(`${feed.padEnd(9)} n=${n} medianRealized≈${median(tokMedians).toFixed(2)}x | winnable(best>=1.02x): ${winnable}/${n} | liqUnknown: ${liqUnknown}`);
  }
  process.exit(0);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
