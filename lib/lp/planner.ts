import { coingecko } from '../coingecko/onchain';

export interface LpPoolPlan {
  poolAddress: string;
  dex: string;
  name: string;
  liquidityUsd: number;
  volume24hUsd: number;
  feeRatePct: number;
  feeAprPct: number;
  windowDays: number;
  priceChangePct: number;
  impermanentLossPct: number;
  feesOverWindowPct: number;
  netOverWindowPct: number;
}

const DAY = 86_400;

// Coingecko onchain doesn't always expose a pool's fee tier, so approximate by DEX.
const DEX_FEE_PCT: { match: string; fee: number }[] = [
  { match: 'raydium', fee: 0.25 },
  { match: 'orca', fee: 0.3 },
  { match: 'meteora', fee: 0.2 },
  { match: 'lifinity', fee: 0.2 },
  { match: 'phoenix', fee: 0.05 },
];
export function feeRateForDex(dex: string): number {
  const d = (dex || '').toLowerCase();
  return DEX_FEE_PCT.find((x) => d.includes(x.match))?.fee ?? 0.25;
}

// Impermanent loss (%) of a 50/50 constant-product LP vs holding, for price ratio r = p_end / p_start.
export function impermanentLossPct(r: number): number {
  if (!(r > 0)) return 0;
  return ((2 * Math.sqrt(r)) / (1 + r) - 1) * 100;
}

export function feeAprPct(volume24hUsd: number, liquidityUsd: number, feeRatePct: number): number {
  if (!(liquidityUsd > 0)) return 0;
  return ((volume24hUsd * (feeRatePct / 100)) / liquidityUsd) * 365 * 100;
}

export async function planLpForToken(mint: string, windowDays = 30, maxPools = 6): Promise<LpPoolPlan[]> {
  const pools = await coingecko.poolsForToken(mint);
  const top = [...pools].sort((a, b) => b.liquidityUsd - a.liquidityUsd).slice(0, maxPools);
  const nowSec = Math.floor(Date.now() / 1000);

  const out = await Promise.all(
    top.map(async (p) => {
      let priceChangePct = 0;
      let il = 0;
      try {
        const daily = await coingecko.ohlcv(p.poolAddress, 'day', { limit: Math.min(1000, windowDays + 3) });
        const win = daily.filter((c) => c.ts >= nowSec - windowDays * DAY);
        if (win.length >= 2 && win[0].open > 0) {
          const r = win[win.length - 1].close / win[0].open;
          if (r > 0) {
            priceChangePct = (r - 1) * 100;
            il = impermanentLossPct(r);
          }
        }
      } catch {}
      const feeRatePct = feeRateForDex(p.dex);
      const apr = feeAprPct(p.volume24hUsd, p.liquidityUsd, feeRatePct);
      const feesOverWindowPct = apr * (windowDays / 365);
      return {
        poolAddress: p.poolAddress,
        dex: p.dex,
        name: p.name,
        liquidityUsd: p.liquidityUsd,
        volume24hUsd: p.volume24hUsd,
        feeRatePct,
        feeAprPct: apr,
        windowDays,
        priceChangePct,
        impermanentLossPct: il,
        feesOverWindowPct,
        netOverWindowPct: feesOverWindowPct + il,
      } satisfies LpPoolPlan;
    })
  );
  return out.sort((a, b) => b.netOverWindowPct - a.netOverWindowPct);
}
