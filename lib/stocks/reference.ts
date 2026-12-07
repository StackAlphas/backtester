export interface StockRef {
  ticker: string;
  priceUsd: number;
  asOf: string | null;
}

export function tickerFromXStock(symbol: string): string | null {
  const s = (symbol || '').trim();
  if (!s) return null;
  const t = s.replace(/x$/i, '').toUpperCase();
  return /^[A-Z][A-Z.]{0,5}$/.test(t) ? t : null;
}

const cache = new Map<string, { at: number; refs: Map<string, StockRef> }>();
const TTL_MS = 60_000;

// Reference price from Yahoo Finance's public chart endpoint (no key). Only a ticker is sent, never
// any user data. Markets closed => regularMarketPrice is the last traded/close price.
async function yahooPrice(ticker: string): Promise<StockRef | null> {
  try {
    const r = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=1d`,
      { cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }
    );
    if (!r.ok) return null;
    const meta = (await r.json())?.chart?.result?.[0]?.meta;
    const price = Number(meta?.regularMarketPrice);
    if (!(price > 0)) return null;
    const asOf = meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10) : null;
    return { ticker, priceUsd: price, asOf };
  } catch {
    return null;
  }
}

export async function fetchStockReferences(tickers: string[]): Promise<Map<string, StockRef>> {
  const uniq = [...new Set(tickers.filter(Boolean).map((t) => t.toUpperCase()))].sort();
  if (!uniq.length) return new Map();
  const key = uniq.join(',');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.refs;

  const refs = new Map<string, StockRef>();
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(5, uniq.length) }, async () => {
      while (i < uniq.length) {
        const t = uniq[i++];
        const ref = await yahooPrice(t);
        if (ref) refs.set(t, ref);
      }
    })
  );
  cache.set(key, { at: Date.now(), refs });
  return refs;
}

export interface PremiumRow {
  symbol: string;
  ticker: string;
  referenceUsd: number | null;
  asOf: string | null;
}

export async function premiumsForSymbols(symbols: string[]): Promise<PremiumRow[]> {
  const pairs = symbols
    .map((symbol) => ({ symbol, ticker: tickerFromXStock(symbol) }))
    .filter((p): p is { symbol: string; ticker: string } => !!p.ticker);
  const refs = await fetchStockReferences(pairs.map((p) => p.ticker));
  return pairs.map((p) => {
    const ref = refs.get(p.ticker);
    return { symbol: p.symbol, ticker: p.ticker, referenceUsd: ref?.priceUsd ?? null, asOf: ref?.asOf ?? null };
  });
}
