import { NextResponse } from 'next/server';
import { screenBacktested } from '@/lib/discovery/backtest-screen';

export const maxDuration = 300;

export async function GET() {
  try {
    return NextResponse.json(await screenBacktested());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'screen failed' }, { status: 502 });
  }
}
