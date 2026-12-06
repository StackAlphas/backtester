import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import { appendEvent, upsertSession } from '@/lib/store/file-store';
import { encryptField } from '@/lib/privacy/crypto';

export async function POST(req: Request) {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) return NextResponse.json({ error: 'no session' }, { status: 400 });
  const { type, payload } = await req.json().catch(() => ({}));
  if (!type) return NextResponse.json({ error: 'type required' }, { status: 400 });

  const ip = ((await headers()).get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  await appendEvent({ ts: Date.now(), sessionId: sid, type: String(type).slice(0, 40), payload: payload ?? null, ipEnc: encryptField(ip) });
  await upsertSession(sid, {});
  return NextResponse.json({ ok: true });
}
