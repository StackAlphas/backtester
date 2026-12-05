import { NextResponse } from 'next/server';
import { mergeRuleSet } from '@/lib/ruleset';
import { runBacktest } from '@/lib/backtest/universe';
import type { RuleSet } from '@/lib/backtest/types';

export const maxDuration = 300; // allow a full run

const NUMERIC_KEYS: (keyof RuleSet)[] = [
  'minAgeMinutes', 'maxAgeHours', 'minLiquidityUsd', 'minVolume24hUsd', 'minHolders',
  'maxTop10Pct', 'tpPct', 'slPct', 'trailPct', 'maxHoldDays', 'tradeUsd', 'swapFeeBps',
  'fixedFeeUsd', 'rugRecoveryFactor',
];

function parseRules(src: Record<string, unknown>): Partial<RuleSet> {
  const out: Partial<RuleSet> = {};
  for (const k of NUMERIC_KEYS) {
    const v = src[k];
    if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) {
      (out as Record<string, number>)[k] = Number(v);
    }
  }
  return out;
}

async function handle(partial: Partial<RuleSet>, limit: number | undefined) {
  const rules = mergeRuleSet(partial);
  const report = await runBacktest({ rules, limit });
  return NextResponse.json(report);
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const limit = body.limit !== undefined ? Number(body.limit) : undefined;
  return handle(parseRules(body.rules ?? body ?? {}), Number.isFinite(limit) ? limit : undefined);
}

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const obj: Record<string, string> = {};
  sp.forEach((v, k) => (obj[k] = v));
  const limit = sp.get('limit') ? Number(sp.get('limit')) : 40; // default fast run
  return handle(parseRules(obj), Number.isFinite(limit) ? limit : 40);
}
