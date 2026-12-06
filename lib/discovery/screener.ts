import { coingecko, type PoolSummary, type TokenSecurity } from '../coingecko/onchain';

export type MaxAge = '24h' | '7d' | '2w' | '1m';
const AGE_DAYS: Record<MaxAge, number> = { '24h': 1, '7d': 7, '2w': 14, '1m': 30 };

const MIN_TRADERS_24H = 1000;
const DEFAULT_MIN_LIQUIDITY = 10_000;
const TOP_N = 5;
const MAX_TOKEN_INFO_LOOKUPS = 18;

export interface Check {
  label: string;
  pass: boolean;
  detail: string;
}

export interface Survivor {
  poolAddress: string;
  mint: string;
  symbol: string;
  name: string;
  ageDays: number | null;
  uniqueTraders24h: number;
  liquidityUsd: number;
  priceChange24hPct: number;
  gtScore: number | null;
  top10Pct: number | null;
  checks: Check[];
  qualified: boolean;
  score: number;
}

export interface DiscoveryResult {
  maxAge: MaxAge;
  maxAgeDays: number;
  generatedAt: string;
  scanned: number;
  qualified: number;
  top: Survivor[];
  dataSource: string;
}

function ageDaysOf(p: PoolSummary): number | null {
  if (!p.poolCreatedAt) return null;
  return (Date.now() - p.poolCreatedAt.getTime()) / 86_400_000;
}

async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export interface ScreenOpts {
  maxAge?: MaxAge;
  minLiquidityUsd?: number;
}

export async function screenSurvivors(opts: ScreenOpts = {}): Promise<DiscoveryResult> {
  const maxAge = opts.maxAge ?? '7d';
  const maxAgeDays = AGE_DAYS[maxAge];
  const minLiquidity = opts.minLiquidityUsd ?? DEFAULT_MIN_LIQUIDITY;

  const PAGES = 4;
  const feeds = await Promise.all([
    ...Array.from({ length: PAGES }, (_, i) => coingecko.newPools(i + 1).catch(() => [])),
    ...Array.from({ length: PAGES }, (_, i) =>
      coingecko
        .megafilterPools({ minLiquidityUsd: minLiquidity, sort: 'h24_volume_usd_desc', page: i + 1 })
        .catch(() => [])
    ),
    coingecko.trendingPools().catch(() => []),
  ]);
  const byPool = new Map<string, PoolSummary>();
  for (const p of feeds.flat()) if (p.poolAddress) byPool.set(p.poolAddress, p);
  const candidates = [...byPool.values()];

  const pre = candidates.filter((p) => {
    const age = ageDaysOf(p);
    return (
      age != null && age <= maxAgeDays &&
      p.uniqueTraders24h > MIN_TRADERS_24H &&
      p.liquidityUsd >= minLiquidity
    );
  });

  pre.sort((a, b) => b.priceChange24hPct - a.priceChange24hPct);
  const shortlist = pre.slice(0, MAX_TOKEN_INFO_LOOKUPS);

  const infos = await mapLimit(shortlist, 5, (p) => coingecko.tokenInfo(p.baseMint).catch(() => null));

  const evaluated: Survivor[] = shortlist.map((p, i) => {
    const info = infos[i];
    const age = ageDaysOf(p);
    const checks = buildChecks(p, info, age, maxAge, maxAgeDays, minLiquidity);
    const qualified = checks.every((c) => c.pass);
    return {
      poolAddress: p.poolAddress,
      mint: p.baseMint,
      symbol: info?.symbol || p.name.split(' / ')[0] || p.baseMint.slice(0, 6),
      name: p.name,
      ageDays: age,
      uniqueTraders24h: p.uniqueTraders24h,
      liquidityUsd: p.liquidityUsd,
      priceChange24hPct: p.priceChange24hPct,
      gtScore: info?.gtScore ?? null,
      top10Pct: info?.top10Pct ?? null,
      checks,
      qualified,
      score: p.priceChange24hPct,
    };
  });

  const top = evaluated
    .filter((s) => s.qualified)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_N);

  return {
    maxAge,
    maxAgeDays,
    generatedAt: new Date().toISOString(),
    scanned: candidates.length,
    qualified: evaluated.filter((s) => s.qualified).length,
    top,
    dataSource: 'Coingecko onchain (megafilter + trending), live',
  };
}

function buildChecks(
  p: PoolSummary,
  info: TokenSecurity | null,
  ageDays: number | null,
  maxAge: MaxAge,
  maxAgeDays: number,
  minLiquidity: number
): Check[] {
  const checks: Check[] = [
    {
      label: `Age ≤ ${maxAge}`,
      pass: ageDays != null && ageDays <= maxAgeDays,
      detail: ageDays != null ? `${ageDays.toFixed(1)}d old` : 'age unknown',
    },
    {
      label: 'Traders > 1,000 (24h)',
      pass: p.uniqueTraders24h > MIN_TRADERS_24H,
      detail: `${p.uniqueTraders24h.toLocaleString()} unique traders`,
    },
    {
      label: `Liquidity ≥ $${minLiquidity.toLocaleString()}`,
      pass: p.liquidityUsd >= minLiquidity,
      detail: `$${Math.round(p.liquidityUsd).toLocaleString()}`,
    },
    {
      label: 'Not a honeypot',
      pass: info != null && !info.isHoneypot,
      detail: info == null ? 'security data unavailable' : info.isHoneypot ? 'honeypot' : 'clean',
    },
    {
      label: 'No freeze authority',
      pass: info != null && !info.freezeAuthority,
      detail: info?.freezeAuthority ? 'freeze authority active' : 'none',
    },
  ];
  return checks;
}
