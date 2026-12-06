import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { saveRun } from '@/lib/store/file-store';

// Save an immutable snapshot of a backtest result → returns a short id for /r/<id>.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (!body?.report) return NextResponse.json({ error: 'report required' }, { status: 400 });
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  await saveRun(id, { report: body.report, label: String(body.label ?? 'Backtest').slice(0, 80), savedAt: Date.now() });
  return NextResponse.json({ id });
}
