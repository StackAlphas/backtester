import { NextResponse } from 'next/server';
import { coingecko } from '@/lib/coingecko/onchain';

export const maxDuration = 30;

// Search any Solana token on Coingecko by name / symbol / address.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get('q') ?? '';
  if (q.trim().length < 1) return NextResponse.json({ tokens: [] });
  try {
    return NextResponse.json({ tokens: await coingecko.searchTokens(q) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'search failed' }, { status: 502 });
  }
}
