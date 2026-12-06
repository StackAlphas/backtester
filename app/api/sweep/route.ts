import { NextResponse } from 'next/server';
import { mergeRuleSet } from '@/lib/ruleset';
import { runSweep } from '@/lib/backtest/sweep';
import { parseRules, buildSource, type UniverseSpec } from '@/lib/backtest/request';

export const maxDuration = 300;

const DEFAULT_TP = [50, 75, 100, 150, 200];
const DEFAULT_SL = [15, 20, 25, 35, 50];

function nums(v: unknown, fallback: number[]): number[] {
  if (!Array.isArray(v)) return fallback;
  const out = v.map(Number).filter((n) => Number.isFinite(n) && n > 0).slice(0, 7);
  return out.length ? out : fallback;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const rules = mergeRuleSet(parseRules(body.rules ?? {}));
  const limit = Number.isFinite(Number(body.limit)) ? Number(body.limit) : 40;
  try {
    const result = await runSweep({
      rules,
      source: buildSource(body.universe as UniverseSpec | undefined),
      tpValues: nums(body.tpValues, DEFAULT_TP),
      slValues: nums(body.slValues, DEFAULT_SL),
      limit,
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'sweep failed' }, { status: 502 });
  }
}
