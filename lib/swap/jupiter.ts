const SOL_MINT = 'So11111111111111111111111111111111111111112';
const JUP = 'https://api.jup.ag/swap/v1';

export interface SwapQuote {
  swapTransaction: string; // base64 VersionedTransaction, built for userPublicKey
  inSol: number;
  inLamports: number;
  outAmountRaw: string;
  outAmount: number; // human units
  minOutAmount: number; // human units, after slippage
  decimals: number;
  priceImpactPct: number; // fraction, e.g. 0.012 = 1.2%
  slippageBps: number;
  routeLabels: string[];
}

export async function buildSwap(
  outputMint: string,
  amountSol: number,
  userPublicKey: string,
  slippageBps = 100,
  decimals = 0
): Promise<SwapQuote> {
  const inLamports = Math.max(1, Math.round(amountSol * 1e9));
  const qr = await fetch(
    `${JUP}/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${inLamports}&slippageBps=${slippageBps}`,
    { cache: 'no-store' }
  );
  if (!qr.ok) throw new Error(`quote failed (${qr.status})`);
  const quote = await qr.json();
  if (!quote || quote.error || !quote.outAmount) throw new Error(quote?.error || 'no swap route for this token');

  const sr = await fetch(`${JUP}/swap`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: 'auto',
    }),
  });
  if (!sr.ok) throw new Error(`swap build failed (${sr.status})`);
  const swap = await sr.json();
  if (!swap?.swapTransaction) throw new Error(swap?.error || 'swap build failed');

  const div = Math.pow(10, decimals);
  return {
    swapTransaction: swap.swapTransaction,
    inSol: amountSol,
    inLamports,
    outAmountRaw: String(quote.outAmount),
    outAmount: Number(quote.outAmount) / div,
    minOutAmount: Number(quote.otherAmountThreshold ?? quote.outAmount) / div,
    decimals,
    priceImpactPct: Number(quote.priceImpactPct) || 0,
    slippageBps,
    routeLabels: (quote.routePlan ?? []).map((r: any) => r?.swapInfo?.label).filter(Boolean),
  };
}
