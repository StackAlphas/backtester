import { coingecko } from '../coingecko/onchain';

export interface FundingRow {
  market: string;
  symbol: string;
  priceUsd: number;
  fundingRatePct: number;
  openInterestUsd: number;
  basisPct: number;
}

export interface FundingReport {
  coin: string;
  spotUsd: number;
  rows: FundingRow[];
  avgFundingPct: number;
  avgBasisPct: number;
  totalOpenInterestUsd: number;
  alerts: string[];
  generatedAt: string;
  dataSource: string;
}

export const FUNDING_COINS: Record<string, { index: string; spotId: string; label: string }> = {
  SOL: { index: 'SOL', spotId: 'solana', label: 'Solana (SOL)' },
  BTC: { index: 'BTC', spotId: 'bitcoin', label: 'Bitcoin (BTC)' },
  ETH: { index: 'ETH', spotId: 'ethereum', label: 'Ethereum (ETH)' },
};

export function basisPct(perpPriceUsd: number, spotUsd: number): number {
  if (!(spotUsd > 0) || !(perpPriceUsd > 0)) return 0;
  return ((perpPriceUsd - spotUsd) / spotUsd) * 100;
}

export async function fundingBasis(
  coin: string,
  alertFundingPct = 0.05,
  alertBasisPct = 0.5
): Promise<FundingReport> {
  const key = (coin || 'SOL').toUpperCase();
  const meta = FUNDING_COINS[key] ?? FUNDING_COINS.SOL;
  const [derivs, spot] = await Promise.all([coingecko.derivatives(), coingecko.simplePrice([meta.spotId])]);
  const spotUsd = spot[meta.spotId] ?? 0;

  const rows: FundingRow[] = [];
  for (const d of derivs) {
    if (String(d.index_id ?? '').toUpperCase() !== meta.index) continue;
    if (d.expired_at) continue; // perpetuals only
    const price = Number(d.price) || 0;
    const funding = d.funding_rate != null && Number.isFinite(Number(d.funding_rate)) ? Number(d.funding_rate) : 0;
    const oi = Number(d.open_interest) || 0;
    const basis = d.basis != null && Number.isFinite(Number(d.basis)) ? Number(d.basis) : basisPct(price, spotUsd);
    rows.push({ market: d.market ?? '', symbol: String(d.symbol ?? ''), priceUsd: price, fundingRatePct: funding, openInterestUsd: oi, basisPct: basis });
  }
  rows.sort((a, b) => b.openInterestUsd - a.openInterestUsd);

  const n = rows.length || 1;
  const avgFundingPct = rows.reduce((s, r) => s + r.fundingRatePct, 0) / n;
  const avgBasisPct = rows.reduce((s, r) => s + r.basisPct, 0) / n;
  const totalOpenInterestUsd = rows.reduce((s, r) => s + r.openInterestUsd, 0);

  const alerts: string[] = [];
  for (const r of rows) {
    if (Math.abs(r.fundingRatePct) >= alertFundingPct) alerts.push(`${r.market}: funding ${r.fundingRatePct >= 0 ? '+' : ''}${r.fundingRatePct.toFixed(4)}%`);
    if (Math.abs(r.basisPct) >= alertBasisPct) alerts.push(`${r.market}: basis ${r.basisPct >= 0 ? '+' : ''}${r.basisPct.toFixed(2)}%`);
  }

  return {
    coin: meta.label,
    spotUsd,
    rows,
    avgFundingPct,
    avgBasisPct,
    totalOpenInterestUsd,
    alerts,
    generatedAt: new Date().toISOString(),
    dataSource: 'Coingecko /derivatives + /simple/price',
  };
}
