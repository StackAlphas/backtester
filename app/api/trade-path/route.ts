import { NextResponse } from 'next/server';
import { coingecko } from '@/lib/coingecko/onchain';

export const maxDuration = 60;

// Hourly OHLCV over a trade's hold window, for the single-trade drill-down chart.
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const pool = sp.get('pool');
  const entryTs = Number(sp.get('entryTs'));
  const days = Math.min(60, Math.max(1, Number(sp.get('days')) || 14));
  if (!pool || !Number.isFinite(entryTs)) {
    return NextResponse.json({ error: 'pool and entryTs required' }, { status: 400 });
  }
  try {
    const horizon = entryTs + days * 86_400 + 3600;
    const hours = Math.ceil((horizon - entryTs) / 3600) + 3;
    const candles = await coingecko.ohlcv(pool, 'hour', { before: horizon, limit: Math.min(1000, hours) });
    const path = candles
      .filter((c) => c.ts >= entryTs && c.ts <= horizon)
      .map((c) => ({ ts: c.ts, h: c.high, l: c.low, c: c.close }));
    return NextResponse.json({ path });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'path failed' }, { status: 502 });
  }
}
