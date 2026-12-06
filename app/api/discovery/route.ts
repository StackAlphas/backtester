import { NextResponse } from 'next/server';
import { screenSurvivors, type MaxAge } from '@/lib/discovery/screener';

export const maxDuration = 120;

const VALID: MaxAge[] = ['24h', '7d', '2w', '1m'];

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const raw = sp.get('maxAge');
  const maxAge: MaxAge = VALID.includes(raw as MaxAge) ? (raw as MaxAge) : '7d';
  const minLiquidityUsd = sp.get('minLiquidityUsd') ? Number(sp.get('minLiquidityUsd')) : undefined;
  try {
    const result = await screenSurvivors({
      maxAge,
      minLiquidityUsd: Number.isFinite(minLiquidityUsd) ? minLiquidityUsd : undefined,
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'discovery failed' }, { status: 502 });
  }
}
