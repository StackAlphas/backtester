import { NextResponse } from 'next/server';

export const maxDuration = 15;

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';

export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get('address');
  if (!address) return NextResponse.json({ error: 'address required' }, { status: 400 });
  try {
    const r = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [address] }),
      cache: 'no-store',
    });
    const j = await r.json();
    const lamports = j?.result?.value;
    if (typeof lamports !== 'number') throw new Error(j?.error?.message || 'no balance');
    return NextResponse.json({ sol: lamports / 1e9, lamports });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'balance lookup failed' }, { status: 502 });
  }
}
