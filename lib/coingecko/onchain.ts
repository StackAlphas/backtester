export type Timeframe = 'day' | 'hour' | 'minute';

export interface Candle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface PoolTrade {
  ts: number;
  kind: 'buy' | 'sell';
  priceUsd: number;
  volumeUsd: number;
}

export interface OnchainPool {
  poolAddress: string;
  dex: string;
  name: string;
  baseMint: string;
  baseSymbol: string;
  poolCreatedAt: Date | null;
  liquidityUsd: number;
  volume24hUsd: number;
  priceUsd: number;
}

export interface PoolSummary {
  poolAddress: string;
  name: string;
  baseMint: string;
  poolCreatedAt: Date | null;
  liquidityUsd: number;
  volume24hUsd: number;
  priceUsd: number;
  priceChange24hPct: number;
  uniqueTraders24h: number;
}

export interface TokenSecurity {
  mint: string;
  symbol: string;
  holdersCount: number;
  top10Pct: number;
  isHoneypot: boolean;
  freezeAuthority: string | null;
  mintAuthority: string | null;
  gtScore: number | null;
  launchpad: string | null;
}

export interface MegafilterOpts {
  minLiquidityUsd?: number;
  sort?: string;
  page?: number;
}

export interface TokenRow {
  poolAddress: string;
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  priceUsd: number;
  priceChange1hPct: number;
  priceChange24hPct: number;
  volume24hUsd: number;
  fdvUsd: number;
  liquidityUsd: number;
  uniqueTraders24h: number;
  ageDays: number | null;
}
export type TokenFeed = 'new' | 'trending' | 'top' | 'stocks';

export interface WalletTrade {
  poolAddress: string;
  dex: string;
  ts: number;
  kind: 'buy' | 'sell';
  tokenAddress: string;
  fillPriceUsd: number;
  volumeUsd: number;
  isAnomalous: boolean;
}

const NETWORK = 'solana';

const TTL = {
  feed: 45_000,
  token: 300_000,
  pools: 60_000,
  trades: 30_000,
  ohlcvLive: 60_000,
  ohlcvHistorical: Infinity,
} as const;

interface CacheEntry {
  value: any;
  expires: number;
}

export class CoingeckoOnchain {
  private get base(): string {
    return (process.env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3').replace(/\/+$/, '');
  }
  private get key(): string {
    return process.env.COINGECKO_API_KEY || '';
  }
  private readonly cache = new Map<string, CacheEntry>();

  get isConfigured(): boolean {
    return this.key.length > 0;
  }

  private async getJson(
    path: string,
    opts: { retries?: number; ttlMs?: number } = {}
  ): Promise<any> {
    if (!this.key) throw new Error('COINGECKO_API_KEY is not set (add it to .env.local)');
    const { retries = 4, ttlMs = 0 } = opts;

    if (ttlMs > 0) {
      const hit = this.cache.get(path);
      if (hit && hit.expires > Date.now()) return hit.value;
    }

    const url = `${this.base}${path}`;
    for (let i = 0; i < retries; i++) {
      try {
        const r = await fetch(url, {
          headers: { Accept: 'application/json', 'x-cg-pro-api-key': this.key },
          cache: 'no-store',
        });
        if (r.status === 429 || r.status >= 500) {
          await sleep(1200 * (i + 1));
          continue;
        }
        const value = r.status === 404 ? null : r.ok ? await r.json() : undefined;
        if (value === undefined) throw new Error(`Coingecko HTTP ${r.status} for ${path}`);
        if (ttlMs > 0) {
          this.cache.set(path, { value, expires: ttlMs === Infinity ? Infinity : Date.now() + ttlMs });
        }
        return value;
      } catch (e) {
        if (i === retries - 1) throw e;
        await sleep(600 * (i + 1));
      }
    }
  }

  async ping(): Promise<boolean> {
    const j = await this.getJson('/ping');
    return typeof j?.gecko_says === 'string';
  }

  async ohlcv(
    poolAddress: string,
    timeframe: Timeframe,
    opts: { aggregate?: number; limit?: number; before?: number; currency?: 'usd' | 'token' } = {}
  ): Promise<Candle[]> {
    const q = new URLSearchParams();
    if (opts.aggregate) q.set('aggregate', String(opts.aggregate));
    q.set('limit', String(opts.limit ?? 1000));
    if (opts.before) q.set('before_timestamp', String(opts.before));
    q.set('currency', opts.currency ?? 'usd');
    const nowSec = Math.floor(Date.now() / 1000);
    const ttlMs = opts.before && opts.before < nowSec - 7200 ? TTL.ohlcvHistorical : TTL.ohlcvLive;
    const j = await this.getJson(
      `/onchain/networks/${NETWORK}/pools/${poolAddress}/ohlcv/${timeframe}?${q.toString()}`,
      { ttlMs }
    );
    const list: any[] = j?.data?.attributes?.ohlcv_list ?? [];
    return list
      .map((c) => ({
        ts: Number(c[0]),
        open: Number(c[1]),
        high: Number(c[2]),
        low: Number(c[3]),
        close: Number(c[4]),
        volumeUsd: Number(c[5]),
      }))
      .filter((c) => Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.ts - b.ts);
  }

  async poolTrades(poolAddress: string, minVolumeUsd = 0): Promise<PoolTrade[]> {
    const q = new URLSearchParams();
    if (minVolumeUsd > 0) q.set('trade_volume_in_usd_greater_than', String(minVolumeUsd));
    const j = await this.getJson(
      `/onchain/networks/${NETWORK}/pools/${poolAddress}/trades?${q.toString()}`,
      { ttlMs: TTL.trades }
    );
    const rows: any[] = j?.data ?? [];
    return rows.map((t) => {
      const a = t.attributes ?? {};
      return {
        ts: a.block_timestamp ? Math.floor(new Date(a.block_timestamp).getTime() / 1000) : 0,
        kind: (a.kind === 'sell' ? 'sell' : 'buy') as 'buy' | 'sell',
        priceUsd: Number(a.price_to_in_usd ?? a.price_from_in_usd ?? 0),
        volumeUsd: Number(a.volume_in_usd ?? 0),
      };
    });
  }

  async poolsForToken(tokenMint: string): Promise<OnchainPool[]> {
    const j = await this.getJson(
      `/onchain/networks/${NETWORK}/tokens/${tokenMint}/pools?include=base_token,dex`,
      { ttlMs: TTL.pools }
    );
    const included = new Map<string, any>();
    for (const inc of j?.included ?? []) included.set(inc.id, inc);
    return (j?.data ?? []).map((p: any) => {
      const a = p.attributes ?? {};
      const baseId: string = p.relationships?.base_token?.data?.id ?? '';
      const tok = included.get(baseId)?.attributes;
      return {
        poolAddress: a.address ?? '',
        dex: p.relationships?.dex?.data?.id ?? '',
        name: a.name ?? '',
        baseMint: baseId.replace(/^solana_/, ''),
        baseSymbol: tok?.symbol ?? '',
        poolCreatedAt: a.pool_created_at ? new Date(a.pool_created_at) : null,
        liquidityUsd: parseFloat(a.reserve_in_usd ?? '0') || 0,
        volume24hUsd: parseFloat(a.volume_usd?.h24 ?? '0') || 0,
        priceUsd: parseFloat(a.base_token_price_usd ?? '0') || 0,
      };
    });
  }

  private parsePoolSummary(p: any): PoolSummary {
    const a = p.attributes ?? {};
    const baseId: string = p.relationships?.base_token?.data?.id ?? '';
    return {
      poolAddress: a.address ?? '',
      name: a.name ?? '',
      baseMint: baseId.replace(/^solana_/, ''),
      poolCreatedAt: a.pool_created_at ? new Date(a.pool_created_at) : null,
      liquidityUsd: parseFloat(a.reserve_in_usd ?? '0') || 0,
      volume24hUsd: parseFloat(a.volume_usd?.h24 ?? '0') || 0,
      priceUsd: parseFloat(a.base_token_price_usd ?? '0') || 0,
      priceChange24hPct: parseFloat(a.price_change_percentage?.h24 ?? '0') || 0,
      uniqueTraders24h: Number(a.transactions?.h24?.unique_traders ?? 0) || 0,
    };
  }

  async trendingPools(page = 1): Promise<PoolSummary[]> {
    const j = await this.getJson(`/onchain/networks/${NETWORK}/trending_pools?page=${page}`, { ttlMs: TTL.feed });
    return (j?.data ?? []).map((p: any) => this.parsePoolSummary(p));
  }

  async newPools(page = 1): Promise<PoolSummary[]> {
    const j = await this.getJson(`/onchain/networks/${NETWORK}/new_pools?page=${page}`, { ttlMs: TTL.feed });
    return (j?.data ?? []).map((p: any) => this.parsePoolSummary(p));
  }

  async tokenList(feed: TokenFeed, page = 1, ttlMs: number = TTL.feed): Promise<TokenRow[]> {
    if (feed === 'stocks') return this.searchTokens('xStock', ttlMs, 40);
    const path =
      feed === 'trending'
        ? `/onchain/networks/${NETWORK}/trending_pools?include=base_token&page=${page}`
        : feed === 'top'
        ? `/onchain/pools/megafilter?networks=${NETWORK}&sort=h24_volume_usd_desc&include=base_token&page=${page}`
        : `/onchain/networks/${NETWORK}/new_pools?include=base_token&page=${page}`;
    const j = await this.getJson(path, { ttlMs });
    const inc = new Map<string, any>();
    for (const i of j?.included ?? []) inc.set(i.id, i);
    const now = Date.now();
    return (j?.data ?? [])
      .map((p: any) => this.parseTokenRow(p, inc, now))
      .filter((r: TokenRow) => r.poolAddress && r.mint);
  }

  private parseTokenRow(p: any, inc: Map<string, any>, now: number): TokenRow {
    const a = p.attributes ?? {};
    const baseId: string = p.relationships?.base_token?.data?.id ?? '';
    const tok = inc.get(baseId)?.attributes ?? {};
    return {
      poolAddress: a.address ?? '',
      mint: baseId.replace(/^solana_/, ''),
      symbol: tok.symbol ?? (a.name ?? '').split(' / ')[0] ?? '',
      name: tok.name ?? a.name ?? '',
      imageUrl: tok.image_url && tok.image_url !== 'missing.png' ? tok.image_url : null,
      priceUsd: parseFloat(a.base_token_price_usd ?? '0') || 0,
      priceChange1hPct: parseFloat(a.price_change_percentage?.h1 ?? '0') || 0,
      priceChange24hPct: parseFloat(a.price_change_percentage?.h24 ?? '0') || 0,
      volume24hUsd: parseFloat(a.volume_usd?.h24 ?? '0') || 0,
      fdvUsd: parseFloat(a.fdv_usd ?? '0') || 0,
      liquidityUsd: parseFloat(a.reserve_in_usd ?? '0') || 0,
      uniqueTraders24h: Number(a.transactions?.h24?.unique_traders ?? 0) || 0,
      ageDays: a.pool_created_at ? (now - new Date(a.pool_created_at).getTime()) / 86_400_000 : null,
    };
  }

  async searchTokens(query: string, ttlMs = 30_000, limit = 12): Promise<TokenRow[]> {
    const q = query.trim();
    if (!q) return [];
    const j = await this.getJson(
      `/onchain/search/pools?query=${encodeURIComponent(q)}&network=${NETWORK}&include=base_token`,
      { ttlMs }
    );
    const inc = new Map<string, any>();
    for (const i of j?.included ?? []) inc.set(i.id, i);
    const now = Date.now();
    const best = new Map<string, TokenRow>();
    for (const p of j?.data ?? []) {
      const row = this.parseTokenRow(p, inc, now);
      if (!row.poolAddress || !row.mint) continue;
      const prev = best.get(row.mint);
      if (!prev || row.liquidityUsd > prev.liquidityUsd) best.set(row.mint, row);
    }
    return [...best.values()].sort((a, b) => b.liquidityUsd - a.liquidityUsd).slice(0, limit);
  }

  async megafilterPools(opts: MegafilterOpts = {}): Promise<PoolSummary[]> {
    const q = new URLSearchParams({ networks: NETWORK });
    if (opts.minLiquidityUsd) q.set('reserve_in_usd_min', String(opts.minLiquidityUsd));
    q.set('sort', opts.sort ?? 'h24_volume_usd_desc');
    q.set('page', String(opts.page ?? 1));
    const j = await this.getJson(`/onchain/pools/megafilter?${q.toString()}`, { ttlMs: TTL.feed });
    return (j?.data ?? []).map((p: any) => this.parsePoolSummary(p));
  }

  async walletTrades(address: string): Promise<WalletTrade[]> {
    const j = await this.getJson(`/onchain/networks/${NETWORK}/wallets/${address}/trades`, { ttlMs: TTL.trades });
    const rows: any[] = j?.data ?? [];
    return rows
      .map((r) => {
        const a = r.attributes ?? {};
        const buy = a.kind === 'buy';
        return {
          poolAddress: a.pool_address ?? '',
          dex: a.pool_dex ?? '',
          ts: a.block_timestamp ? Math.floor(new Date(a.block_timestamp).getTime() / 1000) : 0,
          kind: (buy ? 'buy' : 'sell') as 'buy' | 'sell',
          tokenAddress: buy ? a.to_token_address : a.from_token_address,
          fillPriceUsd: Number(buy ? a.price_to_in_usd : a.price_from_in_usd) || 0,
          volumeUsd: Number(a.volume_in_usd) || 0,
          isAnomalous: a.is_anomalous === true,
        };
      })
      .filter((t) => t.poolAddress && t.fillPriceUsd > 0 && t.volumeUsd > 0 && t.ts > 0);
  }

  async tokenInfo(mint: string): Promise<TokenSecurity | null> {
    const j = await this.getJson(`/onchain/networks/${NETWORK}/tokens/${mint}/info`, { ttlMs: TTL.token });
    const a = j?.data?.attributes;
    if (!a) return null;
    return {
      mint,
      symbol: a.symbol ?? '',
      holdersCount: Number(a.holders?.count ?? 0) || 0,
      top10Pct: parseFloat(a.holders?.distribution_percentage?.top_10 ?? '0') || 0,
      isHoneypot: a.is_honeypot === true,
      freezeAuthority: a.freeze_authority ?? null,
      mintAuthority: a.mint_authority ?? null,
      gtScore: a.gt_score != null ? Number(a.gt_score) : null,
      launchpad: a.launchpad_details ?? null,
    };
  }

  async tokenDecimals(mint: string): Promise<number> {
    try {
      const j = await this.getJson(`/onchain/networks/${NETWORK}/tokens/${mint}`, { ttlMs: TTL.token });
      const d = Number(j?.data?.attributes?.decimals);
      return Number.isFinite(d) ? d : 0;
    } catch {
      return 0;
    }
  }

  // Non-onchain Coingecko Pro endpoints (same base + key) for the derivatives/spot tools.
  async derivatives(): Promise<any[]> {
    const j = await this.getJson('/derivatives', { ttlMs: 30_000 });
    return Array.isArray(j) ? j : [];
  }

  async simplePrice(ids: string[]): Promise<Record<string, number>> {
    const uniq = [...new Set(ids.filter(Boolean))];
    if (!uniq.length) return {};
    const j = await this.getJson(`/simple/price?ids=${encodeURIComponent(uniq.join(','))}&vs_currencies=usd`, { ttlMs: 20_000 });
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(j ?? {})) out[k] = Number((v as any)?.usd) || 0;
    return out;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export const coingecko = new CoingeckoOnchain();
