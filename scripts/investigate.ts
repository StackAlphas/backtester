/* Investigation: do most tokens/stocks lose regardless of strategy? Runs the REAL engine
 * (simulateCall + the same OHLCV stitch as the app) over 100 tokens × 100 strategies → CSV.
 * Run: npx tsx scripts/investigate.ts */
import fs from 'node:fs';
import { coingecko, type Candle, type TokenFeed } from '../lib/coingecko/onchain';
import { simulateCall, type CallInput } from '../lib/backtest/simulate';
import { mergeRuleSet } from '../lib/ruleset';

// load .env.local (coingecko reads env lazily, so setting it here is fine)
for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}

const DAY = 86_400, HOUR = 3600, MIN_WIN_H = 16, HOLD_D = 14;

async function mapPool<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  }));
  return out;
}

async function windowFor(pool: string, entryTs: number): Promise<Candle[]> {
  const horizon = entryTs + HOLD_D * DAY + HOUR;
  const hours = Math.ceil((horizon - entryTs) / HOUR) + 2;
  const [hourly, minute] = await Promise.all([
    coingecko.ohlcv(pool, 'hour', { before: horizon, limit: Math.min(1000, hours) }),
    coingecko.ohlcv(pool, 'minute', { before: Math.min(horizon, entryTs + MIN_WIN_H * HOUR), limit: 1000 }).catch(() => [] as Candle[]),
  ]);
  const mh = Math.min(horizon, entryTs + MIN_WIN_H * HOUR);
  const minEarly = minute.filter((c) => c.ts >= entryTs && c.ts < mh);
  const early = minEarly.length ? minEarly : hourly.filter((c) => c.ts >= entryTs && c.ts < mh);
  const late = hourly.filter((c) => c.ts >= mh);
  return [...early, ...late].sort((a, b) => a.ts - b.ts);
}
const typical = (c: Candle) => (c.high + c.low + c.close) / 3;

async function main() {
  // 100 strategies: TP × SL × trailing grid
  const tps = [30, 60, 100, 200, 400], sls = [15, 25, 40, 70], trails = [20, 40, 60, 90, 99];
  const strategies: { id: number; tpPct: number; slPct: number; trailPct: number }[] = [];
  let sid = 0;
  for (const tpPct of tps) for (const slPct of sls) for (const trailPct of trails) strategies.push({ id: ++sid, tpPct, slPct, trailPct });

  // ~100 tokens, gathered PER FEED so stocks are guaranteed represented (the user flagged stocks).
  const feeds: TokenFeed[] = ['trending', 'top', 'new', 'stocks'];
  const PER_FEED = 25;
  const seen = new Map<string, { symbol: string; mint: string; poolAddress: string; liquidityUsd: number; feed: string }>();
  for (const f of feeds) {
    let got = 0;
    for (const page of [1, 2, 3]) {
      if (got >= PER_FEED) break;
      try {
        const rows = await coingecko.tokenList(f, page, 60_000);
        for (const r of rows) {
          if (got >= PER_FEED) break;
          if (r.mint && !seen.has(r.mint)) { seen.set(r.mint, { symbol: r.symbol, mint: r.mint, poolAddress: r.poolAddress, liquidityUsd: r.liquidityUsd, feed: f }); got++; }
        }
      } catch {}
    }
  }
  const tokens = [...seen.values()];
  const now = Math.floor(Date.now() / 1000);
  console.log(`gathered ${tokens.length} tokens across ${feeds.join('/')}, ${strategies.length} strategies × 2 bases → ${tokens.length * strategies.length * 2} combos`);

  // Two entry bases, compared side by side:
  //  - "earliest-open" = the CURRENT single-token default: buy the pool's first daily candle OPEN, hold 14d.
  //  - "recent-typical" = the PROPOSED FIX: buy ~14d ago at the entry candle's typical price ((H+L+C)/3), hold to now.
  type Basis = 'earliest-open' | 'recent-typical';
  const header = ['token', 'mint', 'feed', 'basis', 'strategyId', 'tpPct', 'slPct', 'trailPct', 'maxHoldDays', 'tradeUsd', 'candles', 'paperPeak', 'realized', 'exitReason', 'sellable', 'pnlUsd', 'entryPrice', 'windowMedian', 'entryVsMedian'];
  const lines: string[] = [header.join(',')];
  const stat: Record<Basis, { total: number; win: number; loss: number; flat: number; noData: number; realizedSum: number }> = {
    'earliest-open': { total: 0, win: 0, loss: 0, flat: 0, noData: 0, realizedSum: 0 },
    'recent-typical': { total: 0, win: 0, loss: 0, flat: 0, noData: 0, realizedSum: 0 },
  };
  const perToken: { symbol: string; feed: string; basis: Basis; bestRealized: number; medianRealized: number; outlierEntry: boolean; candles: number }[] = [];

  const runBasis = (t: typeof tokens[number], basis: Basis, entryTs: number, entryPrice: number, candles: Candle[]) => {
    const st = stat[basis];
    const windowVals = candles.filter((c) => c.ts < entryTs + DAY).map((c) => c.close).sort((a, b) => a - b);
    const windowMedian = windowVals.length ? windowVals[Math.floor(windowVals.length / 2)] : entryPrice;
    const entryVsMedian = windowMedian > 0 ? entryPrice / windowMedian : 1;
    const outlierEntry = entryVsMedian > 1.5 || entryVsMedian < 0.67;
    const call: CallInput = { id: 0, symbol: t.symbol, tokenAddress: t.mint, poolAddress: t.poolAddress, entryTs, entryPrice, entryLiquidityUsd: t.liquidityUsd };
    const realizedVals: number[] = [];
    for (const s of strategies) {
      const rules = mergeRuleSet({ tpPct: s.tpPct, slPct: s.slPct, trailPct: s.trailPct, maxHoldDays: HOLD_D, tradeUsd: 50 });
      const r = simulateCall(call, candles, rules);
      st.total++; st.realizedSum += r.realizedMultiple; realizedVals.push(r.realizedMultiple);
      if (r.candles === 0) st.noData++;
      else if (r.realizedMultiple > 1.02) st.win++;
      else if (r.realizedMultiple < 0.98) st.loss++;
      else st.flat++;
      lines.push([t.symbol, t.mint, t.feed, basis, s.id, s.tpPct, s.slPct, s.trailPct, HOLD_D, 50, r.candles, r.paperPeakMultiple.toFixed(4), r.realizedMultiple.toFixed(4), r.exitReason, r.sellable, r.pnlUsd.toFixed(2), entryPrice.toPrecision(6), windowMedian.toPrecision(6), entryVsMedian.toFixed(3)].join(','));
    }
    const sorted = [...realizedVals].sort((a, b) => a - b);
    perToken.push({ symbol: t.symbol, feed: t.feed, basis, bestRealized: realizedVals.length ? Math.max(...realizedVals) : 0, medianRealized: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0, outlierEntry, candles: candles.length });
  };

  await mapPool(tokens, 6, async (t) => {
    let daily: Candle[];
    try { daily = await coingecko.ohlcv(t.poolAddress, 'day', { limit: 1000 }); } catch { return; }
    if (!daily.length) return;
    const genesisTs = daily[0].ts;

    // CURRENT behavior: earliest candle, raw open.
    try {
      const entryTs = genesisTs;
      const entryPrice = daily[0].open > 0 ? daily[0].open : daily[0].close;
      const candles = await windowFor(t.poolAddress, entryTs);
      runBasis(t, 'earliest-open', entryTs, entryPrice, candles);
    } catch {}

    // PROPOSED FIX: enter ~14d ago (clamped to >= genesis for young tokens), robust typical price.
    try {
      const entryTs = Math.max(genesisTs, now - HOLD_D * DAY);
      const candles = await windowFor(t.poolAddress, entryTs);
      const first = candles.find((c) => c.ts >= entryTs) ?? candles[0];
      if (first) runBasis(t, 'recent-typical', entryTs, typical(first) > 0 ? typical(first) : first.close, candles);
    } catch {}
  });

  fs.writeFileSync('backtest-investigation.csv', lines.join('\n'));

  const bases: Basis[] = ['earliest-open', 'recent-typical'];
  for (const basis of bases) {
    const st = stat[basis];
    if (!st.total) continue;
    const pct = (n: number) => `${((n / st.total) * 100).toFixed(1)}%`;
    const pt = perToken.filter((p) => p.basis === basis);
    const withData = pt.filter((p) => p.candles > 0);
    const bestLoses = withData.filter((p) => p.bestRealized < 1).length;
    const outliers = withData.filter((p) => p.outlierEntry).length;
    console.log(`\n=== BASIS: ${basis} ===`);
    console.log(`combos: ${st.total} | win(>1.02x): ${pct(st.win)} | loss(<0.98x): ${pct(st.loss)} | flat: ${pct(st.flat)} | noData: ${pct(st.noData)} | mean realized: ${(st.realizedSum / st.total).toFixed(3)}x`);
    console.log(`tokens with data: ${withData.length}/${pt.length} | BEST-of-100 still loses: ${bestLoses}/${withData.length} | outlier entry candle: ${outliers}/${withData.length}`);
    for (const f of feeds) {
      const g = withData.filter((p) => p.feed === f);
      if (!g.length) continue;
      const med = g.map((p) => p.medianRealized).sort((a, b) => a - b)[Math.floor(g.length / 2)];
      const bestWins = g.filter((p) => p.bestRealized >= 1).length;
      console.log(`  ${f.padEnd(9)} n=${g.length} medianRealized≈${med.toFixed(2)}x | winnable: ${bestWins}/${g.length}`);
    }
  }
  console.log('\nCSV written: backtest-investigation.csv');
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERROR', e); process.exit(1); });
