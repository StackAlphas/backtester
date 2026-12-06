import { runBacktest } from './universe';
import type { UniverseSource } from './sources/types';
import type { RuleSet } from './types';

export interface SweepCell {
  tpPct: number;
  slPct: number;
  winRate: number;
  medianRealized: number;
  meanRealized: number;
  totalPnlUsd: number;
  survivorshipDelta: number;
  resolved: number;
}

export interface SweepResult {
  tpValues: number[];
  slValues: number[];
  cells: SweepCell[];
  best: SweepCell | null;
  baseRules: RuleSet;
  generatedAt: string;
  dataSource: string;
}

export interface SweepOptions {
  rules: RuleSet;
  source?: UniverseSource;
  tpValues: number[];
  slValues: number[];
  limit?: number;
}

export async function runSweep(opts: SweepOptions): Promise<SweepResult> {
  const { rules, source, tpValues, slValues, limit } = opts;
  const cells: SweepCell[] = [];
  let dataSource = '';

  for (const tpPct of tpValues) {
    for (const slPct of slValues) {
      const report = await runBacktest({ rules: { ...rules, tpPct, slPct }, source, limit });
      dataSource = report.dataSource;
      cells.push({
        tpPct,
        slPct,
        winRate: report.winRate,
        medianRealized: report.medianRealized,
        meanRealized: report.meanRealized,
        totalPnlUsd: report.totalPnlUsd,
        survivorshipDelta: report.survivorshipDelta,
        resolved: report.resolved,
      });
    }
  }

  const best = cells.reduce<SweepCell | null>(
    (b, c) => (!b || c.totalPnlUsd > b.totalPnlUsd ? c : b),
    null
  );

  return {
    tpValues,
    slValues,
    cells,
    best,
    baseRules: rules,
    generatedAt: new Date().toISOString(),
    dataSource,
  };
}
