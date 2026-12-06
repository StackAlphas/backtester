import { NextResponse } from 'next/server';
import { walletExecution } from '@/lib/wallet/execution';

export const maxDuration = 120;

// Wallet execution-quality report over public onchain swaps. Address required (client-held).
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get('address');
  if (!address) {
    return NextResponse.json({ error: 'address required' }, { status: 400 });
  }
  try {
    return NextResponse.json(await walletExecution(address));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'execution report failed' }, { status: 502 });
  }
}
