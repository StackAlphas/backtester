import { NextResponse } from 'next/server';

export const maxDuration = 30;

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(req: Request) {
  const sig = new URL(req.url).searchParams.get('sig');
  if (!sig) return NextResponse.json({ error: 'sig required' }, { status: 400 });

  // Poll the chain until the tx is confirmed, failed, or we give up (dropped / blockhash expired).
  for (let i = 0; i < 12; i++) {
    try {
      const r = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignatureStatuses', params: [[sig], { searchTransactionHistory: true }] }),
        cache: 'no-store',
      });
      const v = (await r.json())?.result?.value?.[0];
      if (v) {
        if (v.err) return NextResponse.json({ landed: true, success: false, err: typeof v.err === 'string' ? v.err : JSON.stringify(v.err) });
        if (v.confirmationStatus === 'confirmed' || v.confirmationStatus === 'finalized') {
          return NextResponse.json({ landed: true, success: true, status: v.confirmationStatus });
        }
      }
    } catch {}
    await sleep(2000);
  }
  return NextResponse.json({ landed: false, success: false });
}
