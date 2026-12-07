import { NextResponse } from 'next/server';
import { planLpForToken } from '@/lib/lp/planner';

export const maxDuration = 60;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const mint = sp.get('mint');
  const days = Math.min(365, Math.max(1, Number(sp.get('days')) || 30));
  if (!mint) return NextResponse.json({ error: 'mint required' }, { status: 400 });
  try {
    const pools = await planLpForToken(mint, days);
    return NextResponse.json({ mint, days, pools, dataSource: 'Coingecko onchain (pools + OHLCV)' });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'lp plan failed' }, { status: 502 });
  }
}
