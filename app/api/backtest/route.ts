import { NextResponse } from 'next/server';
import { mergeRuleSet } from '@/lib/ruleset';
import { runBacktest } from '@/lib/backtest/universe';
import { parseRules, buildSource, type UniverseSpec } from '@/lib/backtest/request';
import type { EntryBasis } from '@/lib/backtest/sources/token-list';
import type { RuleSet } from '@/lib/backtest/types';

export const maxDuration = 300;

async function handle(partial: Partial<RuleSet>, limit: number | undefined, spec?: UniverseSpec) {
  const rules = mergeRuleSet(partial);
  const report = await runBacktest({ rules, limit, source: buildSource(spec) });
  return NextResponse.json(report);
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const limit = body.limit !== undefined ? Number(body.limit) : undefined;
  return handle(
    parseRules(body.rules ?? body ?? {}),
    Number.isFinite(limit) ? limit : undefined,
    body.universe as UniverseSpec | undefined
  );
}

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const obj: Record<string, string> = {};
  sp.forEach((v, k) => (obj[k] = v));
  const limit = sp.get('limit') ? Number(sp.get('limit')) : 40;

  const mint = sp.get('mint');
  let spec: UniverseSpec | undefined;
  if (mint) {
    const basisRaw = sp.get('basis') ?? 'ago14';
    let basis: EntryBasis = { kind: 'ago', days: 14 };
    if (basisRaw === 'earliest') basis = { kind: 'earliest' };
    else if (basisRaw.startsWith('ago')) basis = { kind: 'ago', days: Number(basisRaw.slice(3)) || 14 };
    spec = { kind: 'token-list', items: [{ mint, pool: sp.get('pool') ?? undefined }], basis };
  }
  return handle(parseRules(obj), Number.isFinite(limit) ? limit : 40, spec);
}
