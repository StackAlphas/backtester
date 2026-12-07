import { NextResponse } from 'next/server';
import { fundingBasis } from '@/lib/derivatives/funding';

export const maxDuration = 30;

export async function GET(req: Request) {
  const coin = new URL(req.url).searchParams.get('coin') ?? 'SOL';
  try {
    return NextResponse.json(await fundingBasis(coin));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'funding lookup failed' }, { status: 502 });
  }
}
