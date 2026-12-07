import { NextResponse } from 'next/server';
import { coingecko } from '@/lib/coingecko/onchain';
import { premiumsForSymbols } from '@/lib/stocks/reference';

export const maxDuration = 30;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const raw = sp.get('symbols');
  try {
    const symbols = raw
      ? raw.split(',').map((s) => s.trim()).filter(Boolean)
      : (await coingecko.tokenList('stocks', 1).catch(() => [])).map((r) => r.symbol);
    const rows = await premiumsForSymbols(symbols);
    return NextResponse.json({ rows, source: 'Stooq (last close)', at: Date.now() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'premium lookup failed' }, { status: 502 });
  }
}
