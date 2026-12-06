import { coingecko } from '../../coingecko/onchain';
import type { CallInput } from '../simulate';
import type { UniverseSource, UniverseMeta, UniverseQuery } from './types';

export interface TokenListItem {
  mint: string;
  pool?: string;
  symbol?: string;
}

export type EntryBasis =
  | { kind: 'earliest' }
  | { kind: 'ago'; days: number }
  | { kind: 'at'; ts: number };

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
    this.basis = opts.basis ?? { kind: 'ago', days: 14 };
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
    if (!item.mint) return null;
    const pools = await coingecko.poolsForToken(item.mint);
    if (pools.length === 0) return null;

    const deepest = [...pools].sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0];
    const pinned = item.pool ? pools.find((p) => p.poolAddress === item.pool) : undefined;
    const pool = pinned && pinned.liquidityUsd >= deepest.liquidityUsd * 0.5 ? pinned : deepest;
    if (!pool?.poolAddress) return null;

    const daily = await coingecko.ohlcv(pool.poolAddress, 'day', { limit: 1000 });
    if (daily.length === 0) return null;
    const firstTs = daily[0].ts;

    let entryTs: number;
    if (this.basis.kind === 'earliest') entryTs = firstTs;
    else if (this.basis.kind === 'ago') entryTs = Math.floor(Date.now() / 1000) - this.basis.days * DAY;
    else entryTs = this.basis.ts;
    entryTs = Math.max(entryTs, firstTs);

    const entryCandle = [...daily].reverse().find((c) => c.ts <= entryTs) ?? daily[0];
    const typical = (entryCandle.high + entryCandle.low + entryCandle.close) / 3;
    const entryPrice = typical > 0 ? typical : entryCandle.close > 0 ? entryCandle.close : entryCandle.open;
    if (!(entryPrice > 0)) return null;

    return {
      id: idx + 1,
      symbol: item.symbol ?? pool.baseSymbol ?? item.mint.slice(0, 6),
      tokenAddress: item.mint,
      poolAddress: pool.poolAddress,
      entryTs,
      entryPrice,
      entryLiquidityUsd: pool.liquidityUsd,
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
