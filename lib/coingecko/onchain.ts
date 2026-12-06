/**
 * Coingecko onchain API client — the data engine for the Stack Alpha Backtester.
 *
 * SERVER-ONLY. The API key lives in COINGECKO_API_KEY (never NEXT_PUBLIC_, never shipped
 * to the browser). This is the authenticated, full-history counterpart to the free
 * GeckoTerminal data: same onchain dataset, but with OHLCV history back to 2021, pool
 * trades, and — critically — the pools that have since died, which Coingecko retains.
 * That retention is what makes a survivorship-bias-free backtest possible.
 *
 * Docs: https://docs.coingecko.com/  (onchain endpoints; network id = "solana")
 * Auth header: x-cg-pro-api-key
 */


export type Timeframe = 'day' | 'hour' | 'minute';

export interface Candle {
  ts: number; // unix seconds (bucket open time)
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

/** A live pool summary for discovery — fields confirmed present in the V4 probe. */
export interface PoolSummary {
  poolAddress: string;
  name: string;
  baseMint: string;
  poolCreatedAt: Date | null;
  liquidityUsd: number; // reserve_in_usd
  volume24hUsd: number; // volume_usd.h24
  priceUsd: number; // base_token_price_usd
  priceChange24hPct: number; // price_change_percentage.h24
  uniqueTraders24h: number; // transactions.h24.unique_traders
}

/** Token security/holder data for the survival + quality checks. */
export interface TokenSecurity {
  mint: string;
  symbol: string;
  holdersCount: number;
  top10Pct: number; // holders.distribution_percentage.top_10
  isHoneypot: boolean;
  freezeAuthority: string | null;
  mintAuthority: string | null;
  gtScore: number | null;
  launchpad: string | null; // launchpad_details (memecoin/launchpad signal)
}

export interface MegafilterOpts {
  minLiquidityUsd?: number;
  sort?: string; // e.g. 'h24_volume_usd_desc'
  page?: number;
}

/** A rich token row for the explorer table (price, changes, volume, FDV, age). */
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

/** One swap by a wallet — for the execution-quality report. */
export interface WalletTrade {
  poolAddress: string;
  dex: string;
  ts: number; // unix seconds
  kind: 'buy' | 'sell';
  tokenAddress: string; // the memecoin side (not SOL/stable)
  fillPriceUsd: number; // the price the wallet actually got for that token
  volumeUsd: number;
  isAnomalous: boolean;
}

const NETWORK = 'solana';

// Cache TTLs (ms). Live feeds get a short TTL (still realtime, just not re-fetched on every
// window toggle); immutable historical OHLCV is cached for the whole session.
const TTL = {
  feed: 45_000, // trending / megafilter / new_pools
  token: 300_000, // token info (holders/security change slowly)
  pools: 60_000, // pools-for-token
  trades: 30_000, // recent pool trades
  ohlcvLive: 60_000, // OHLCV window touching ~now
  ohlcvHistorical: Infinity, // OHLCV window fully in the past is immutable
} as const;

interface CacheEntry {
  value: any;
  expires: number; // epoch ms; Infinity for immutable
}

export class CoingeckoOnchain {
  /** Read env lazily so the client works regardless of when env is loaded (Next or standalone). */
  private get base(): string {
    return (process.env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3').replace(/\/+$/, '');
  }
  private get key(): string {
    return process.env.COINGECKO_API_KEY || '';
  }
  /** In-process response cache. Short TTL for live data, effectively permanent for immutable
   *  historical windows. Makes window toggles and repeat backtests instant and cheap. A durable
   *  (Neon/KV) layer can replace this later without touching callers. */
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

  /**
   * Historical OHLCV for a pool, oldest→newest. `before` (unix seconds) returns up to
   * `limit` candles strictly before that time, so to capture a window [from, to] pass
   * before=to and a limit covering the span. Works for pools that are now dead.
   */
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
    // A window that ends comfortably in the past is immutable → cache for the session.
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

  /** Recent trades for a pool — used to gauge current sell-side liquidity. */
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

  /** Parse one pool node (trending / megafilter / pools share this attribute shape). */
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

  /** Trending Solana pools — a live candidate feed for discovery. */
  async trendingPools(page = 1): Promise<PoolSummary[]> {
    const j = await this.getJson(`/onchain/networks/${NETWORK}/trending_pools?page=${page}`, { ttlMs: TTL.feed });
    return (j?.data ?? []).map((p: any) => this.parsePoolSummary(p));
  }

  /** Recently created Solana pools — the primary feed for young survivors (max-age filtering). */
  async newPools(page = 1): Promise<PoolSummary[]> {
    const j = await this.getJson(`/onchain/networks/${NETWORK}/new_pools?page=${page}`, { ttlMs: TTL.feed });
    return (j?.data ?? []).map((p: any) => this.parsePoolSummary(p));
  }

  /** Rich token rows for the explorer table (new / trending / top-by-volume), with base-token
   *  symbol + image resolved from the included relationships. */
  async tokenList(feed: TokenFeed, page = 1, ttlMs: number = TTL.feed): Promise<TokenRow[]> {
    // Tokenized stocks (xStocks) on Solana come from the pool search, deduped per token.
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

  /** Search any Solana token by name/symbol/address → one row per token (best-liquidity pool). */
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

  /**
   * Exclusive megafilter — server-side filtered candidate feed. Confirmed path in V4:
   * /onchain/pools/megafilter?networks=solana (the /networks/solana/pools/megafilter form is 404).
   */
  async megafilterPools(opts: MegafilterOpts = {}): Promise<PoolSummary[]> {
    const q = new URLSearchParams({ networks: NETWORK });
    if (opts.minLiquidityUsd) q.set('reserve_in_usd_min', String(opts.minLiquidityUsd));
    q.set('sort', opts.sort ?? 'h24_volume_usd_desc');
    q.set('page', String(opts.page ?? 1));
    const j = await this.getJson(`/onchain/pools/megafilter?${q.toString()}`, { ttlMs: TTL.feed });
    return (j?.data ?? []).map((p: any) => this.parsePoolSummary(p));
  }

  /** A wallet's recent swaps — the universe for the execution-quality report. */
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

  /** Token security + holder data for the survival/quality checks. Null if not indexed. */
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
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export const coingecko = new CoingeckoOnchain();
