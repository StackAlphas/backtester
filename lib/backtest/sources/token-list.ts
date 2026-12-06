import { coingecko } from '../../coingecko/onchain';
import type { CallInput } from '../simulate';
import type { UniverseSource, UniverseMeta, UniverseQuery } from './types';

/**
 * Live, realtime universe: the user's own tokens (pasted mints, or discovered survivors).
 * Resolves the canonical pool, entry time, and entry price from Coingecko on the fly — no
 * hardcoded data. Entry liquidity uses the pool's current reserve as a proxy (documented).
 */

export interface TokenListItem {
  mint: string;
  pool?: string; // pin a specific pool; else the highest-liquidity pool is chosen
  symbol?: string;
}

export type EntryBasis =
  | { kind: 'earliest' } // test from the token's first candle
  | { kind: 'ago'; days: number } // entry N days ago
  | { kind: 'at'; ts: number }; // entry at a chosen unix second

export interface TokenListOptions {
  items: TokenListItem[];
  basis?: EntryBasis;
}

const DAY = 86_400;

export class TokenListSource implements UniverseSource {
  readonly id = 'token-list';
  private readonly items: TokenListItem[];
  private readonly basis: EntryBasis;
  private resolved = 0;
  private rejected = 0;

  constructor(opts: TokenListOptions) {
    this.items = opts.items.filter((i) => i.mint || i.pool);
    this.basis = opts.basis ?? { kind: 'earliest' };
  }

  async calls(opts: UniverseQuery = {}): Promise<CallInput[]> {
    const offset = opts.offset ?? 0;
    const end = opts.limit != null ? offset + opts.limit : this.items.length;
    const slice = this.items.slice(offset, end);

    const out: CallInput[] = [];
    for (const item of slice) {
      try {
        const call = await this.resolve(item, out.length);
        if (call) out.push(call);
        else this.rejected++;
      } catch {
        this.rejected++;
      }
    }
    this.resolved = out.length;
    return out;
  }

  private async resolve(item: TokenListItem, idx: number): Promise<CallInput | null> {
    if (!item.mint) return null; // mint required to resolve pool + history
    const pools = await coingecko.poolsForToken(item.mint);
    if (pools.length === 0) return null;

    const pool =
      (item.pool && pools.find((p) => p.poolAddress === item.pool)) ||
      [...pools].sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0];
    if (!pool?.poolAddress) return null;

    // Daily history gives us the token's lifespan + a price at the entry time.
    const daily = await coingecko.ohlcv(pool.poolAddress, 'day', { limit: 1000 });
    if (daily.length === 0) return null;
    const firstTs = daily[0].ts;

    let entryTs: number;
    if (this.basis.kind === 'earliest') entryTs = firstTs;
    else if (this.basis.kind === 'ago') entryTs = Math.floor(Date.now() / 1000) - this.basis.days * DAY;
    else entryTs = this.basis.ts;
    entryTs = Math.max(entryTs, firstTs);

    // Entry price = the daily candle covering entryTs (open), else the earliest open.
    const atOrBefore = [...daily].reverse().find((c) => c.ts <= entryTs) ?? daily[0];
    const entryPrice = atOrBefore.open > 0 ? atOrBefore.open : atOrBefore.close;
    if (!(entryPrice > 0)) return null;

    return {
      id: idx + 1,
      symbol: item.symbol ?? pool.baseSymbol ?? item.mint.slice(0, 6),
      tokenAddress: item.mint,
      poolAddress: pool.poolAddress,
      entryTs,
      entryPrice,
      entryLiquidityUsd: pool.liquidityUsd, // current reserve as entry proxy (documented)
    };
  }

  describe(): UniverseMeta {
    return {
      id: this.id,
      label: 'Your tokens (live)',
      totalCandidatesLogged: this.items.length,
      calls: this.resolved,
      rejected: this.rejected,
      dataSource: 'Coingecko onchain (live) · resolved from token list',
    };
  }
}
