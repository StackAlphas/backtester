import { NextResponse } from 'next/server';
import { buildSwap } from '@/lib/swap/jupiter';
import { coingecko } from '@/lib/coingecko/onchain';

export const maxDuration = 30;

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const { outputMint, amountSol, userPublicKey, slippageBps } = b as {
    outputMint?: string;
    amountSol?: number;
    userPublicKey?: string;
    slippageBps?: number;
  };
  if (!outputMint || !userPublicKey || !(Number(amountSol) > 0)) {
    return NextResponse.json({ error: 'outputMint, amountSol and userPublicKey are required' }, { status: 400 });
  }
  try {
    const decimals = await coingecko.tokenDecimals(String(outputMint));
    const q = await buildSwap(
      String(outputMint),
      Number(amountSol),
      String(userPublicKey),
      Math.min(5000, Math.max(10, Number(slippageBps) || 100)),
      decimals
    );
    return NextResponse.json(q);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'swap failed' }, { status: 502 });
  }
}
