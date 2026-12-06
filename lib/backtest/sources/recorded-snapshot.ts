import snapshot from '../../../data/recorded-calls.json';
import type { CallInput } from '../simulate';
import type { UniverseSource, UniverseMeta, UniverseQuery } from './types';

interface RawCall {
  id: number;
  symbol: string | null;
  tokenAddress: string;
  poolAddress: string | null;
  alertedAt: string | null;
  priceAtAlert: number | null;
  liquidityUsd: number;
  volume24hUsd: number;
  holderCount: number;
  top10Pct: number;
  poolCreatedAt: string | null;
  peakMultiple: number;
}

interface SnapshotShape {
  source: string;
  universe: { totalCandidatesLogged: number; calls: number; rejected: number };
  calls: RawCall[];
}

const snap = snapshot as unknown as SnapshotShape;

function usableCalls(): CallInput[] {
  return snap.calls
    .filter((c) => c.poolAddress && c.alertedAt && c.priceAtAlert != null && c.priceAtAlert > 0)
    .map((c) => {
      const entryTs = Math.floor(new Date(c.alertedAt as string).getTime() / 1000);
      const createdTs = c.poolCreatedAt ? Math.floor(new Date(c.poolCreatedAt).getTime() / 1000) : 0;
      return {
        id: c.id,
        symbol: c.symbol,
        tokenAddress: c.tokenAddress,
        poolAddress: c.poolAddress as string,
        entryTs,
        entryPrice: c.priceAtAlert as number,
        entryLiquidityUsd: c.liquidityUsd,
        volume24hUsd: c.volume24hUsd,
        holderCount: c.holderCount,
        top10Pct: c.top10Pct,
        ageHoursAtEntry: createdTs > 0 ? (entryTs - createdTs) / 3600 : 0,
      };
    });
}

export class RecordedSnapshotSource implements UniverseSource {
  readonly id = 'snapshot';

  calls(opts: UniverseQuery = {}): Promise<CallInput[]> {
    const all = usableCalls();
    const offset = opts.offset ?? 0;
    const end = opts.limit != null ? offset + opts.limit : all.length;
    return Promise.resolve(all.slice(offset, end));
  }

  describe(): UniverseMeta {
    const u = snap.universe;
    return {
      id: this.id,
      label: 'Recorded scanner calls (bias-free)',
      totalCandidatesLogged: Number(u.totalCandidatesLogged),
      calls: Number(u.calls),
      rejected: Number(u.rejected),
      dataSource: `Coingecko onchain OHLCV · ${snap.source}`,
    };
  }
}

export const recordedSnapshotSource = new RecordedSnapshotSource();
