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

import 'server-only';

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

const NETWORK = 'solana';

export class CoingeckoOnchain {
  private readonly base: string;
  private readonly key: string;

  constructor() {
    this.base = (process.env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3').replace(
      /\/+$/,
      ''
    );
    this.key = process.env.COINGECKO_API_KEY || '';
  }

  get isConfigured(): boolean {
    return this.key.length > 0;
  }

  private async getJson(path: string, retries = 4): Promise<any> {
    if (!this.key) throw new Error('COINGECKO_API_KEY is not set (add it to .env.local)');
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
        if (r.status === 404) return null; // pool/token not indexed
        if (!r.ok) throw new Error(`Coingecko HTTP ${r.status} for ${path}`);
        return await r.json();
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
    const j = await this.getJson(
      `/onchain/networks/${NETWORK}/pools/${poolAddress}/ohlcv/${timeframe}?${q.toString()}`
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
      `/onchain/networks/${NETWORK}/pools/${poolAddress}/trades?${q.toString()}`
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
      `/onchain/networks/${NETWORK}/tokens/${tokenMint}/pools?include=base_token,dex`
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
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export const coingecko = new CoingeckoOnchain();
