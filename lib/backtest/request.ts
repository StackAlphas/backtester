import { recordedSnapshotSource } from './sources/recorded-snapshot';
import { TokenListSource, type TokenListItem, type EntryBasis } from './sources/token-list';
import type { UniverseSource } from './sources/types';
import type { RuleSet } from './types';

/** Shared request parsing for the backtest + sweep routes. */

const NUMERIC_KEYS: (keyof RuleSet)[] = [
  'minAgeMinutes', 'maxAgeHours', 'minLiquidityUsd', 'minVolume24hUsd', 'minHolders',
  'maxTop10Pct', 'tpPct', 'slPct', 'trailPct', 'maxHoldDays', 'tradeUsd', 'swapFeeBps',
  'fixedFeeUsd', 'rugRecoveryFactor',
];

export function parseRules(src: Record<string, unknown>): Partial<RuleSet> {
  const out: Partial<RuleSet> = {};
  for (const k of NUMERIC_KEYS) {
    const v = src[k];
    if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) {
      (out as Record<string, number>)[k] = Number(v);
    }
  }
  return out;
}

export interface UniverseSpec {
  kind?: 'snapshot' | 'token-list';
  items?: TokenListItem[];
  basis?: EntryBasis;
}

/** Build the universe source from a request spec (defaults to the built-in snapshot demo). */
export function buildSource(spec: UniverseSpec | undefined): UniverseSource {
  if (spec?.kind === 'token-list' && Array.isArray(spec.items) && spec.items.length > 0) {
    const items = spec.items
      .filter((i) => i && (i.mint || i.pool))
      .slice(0, 50)
      .map((i) => ({ mint: String(i.mint ?? ''), pool: i.pool ? String(i.pool) : undefined, symbol: i.symbol }));
    return new TokenListSource({ items, basis: spec.basis });
  }
  return recordedSnapshotSource;
}
