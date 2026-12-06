import { NextResponse } from 'next/server';
import { verifyWalletSignature, messageIsFresh } from '@/lib/auth/solana';

// Verify a Sign-in-with-Solana signature. Returns the verified wallet; the client holds it
// (address-based), so no server session cookie is needed.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const { pubkey, message, signature } = body as { pubkey?: string; message?: string; signature?: number[] };
  if (!pubkey || !message || !Array.isArray(signature)) {
    return NextResponse.json({ error: 'bad request' }, { status: 400 });
  }
  if (!messageIsFresh(message)) {
    return NextResponse.json({ error: 'message expired — try again' }, { status: 400 });
  }
  const ok = await verifyWalletSignature(pubkey, message, signature);
  if (!ok) return NextResponse.json({ error: 'signature verification failed' }, { status: 401 });
  return NextResponse.json({ ok: true, wallet: pubkey });
}
