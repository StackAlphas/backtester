import type { CallInput } from '../simulate';

/**
 * A UniverseSource yields the set of CallInput the engine replays. It is the one
 * seam that lets the backtester run on different universes — the built-in recorded
 * snapshot, a user's pasted token list, discovered survivors, or a wallet's swaps —
 * without the simulation engine ever changing.
 */
export interface UniverseSource {
  /** Stable id: 'snapshot' | 'token-list' | 'discovery' | 'wallet'. */
  readonly id: string;
  /** Provenance + counts for the report footer. */
  describe(): UniverseMeta;
  /** The calls to simulate, optionally sliced. May hit the network (token-list). */
  calls(opts?: UniverseQuery): Promise<CallInput[]>;
}

export interface UniverseQuery {
  limit?: number;
  offset?: number;
}

export interface UniverseMeta {
  id: string;
  label: string;
  /** Total candidates considered before this became the traded universe (bias context). */
  totalCandidatesLogged: number;
  /** Calls available in this universe. */
  calls: number;
  /** Candidates rejected on the way to the calls (survivorship context). */
  rejected: number;
  /** Human-readable data-source line shown in the UI/report. */
  dataSource: string;
}
