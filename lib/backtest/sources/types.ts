import type { CallInput } from '../simulate';

export interface UniverseSource {
  readonly id: string;
  describe(): UniverseMeta;
  calls(opts?: UniverseQuery): Promise<CallInput[]>;
}

export interface UniverseQuery {
  limit?: number;
  offset?: number;
}

export interface UniverseMeta {
  id: string;
  label: string;
  totalCandidatesLogged: number;
  calls: number;
  rejected: number;
  dataSource: string;
}
