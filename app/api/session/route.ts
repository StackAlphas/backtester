import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import crypto from 'node:crypto';
import { upsertSession } from '@/lib/store/file-store';
import { encryptField } from '@/lib/privacy/crypto';

// Bootstrap a session after the user consents. Captures full IP (encrypted at rest) + coarse geo
// from edge headers. Precise geo is attached separately via /api/geo after the permission prompt.
const SID = 'sid';
const VID = 'vid';

export async function POST() {
  const c = await cookies();
  const h = await headers();
  let sid = c.get(SID)?.value;
  let vid = c.get(VID)?.value;
  const fresh = !sid;
  if (!sid) sid = crypto.randomUUID();
  if (!vid) vid = crypto.randomUUID();

  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown';
  await upsertSession(sid, {
    visitorId: vid,
    ipEnc: encryptField(ip),
    country: h.get('x-vercel-ip-country'),
    region: h.get('x-vercel-ip-country-region'),
    city: h.get('x-vercel-ip-city'),
    userAgent: h.get('user-agent'),
    geoPermission: 'prompt',
  });

  c.set(SID, sid, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 7 * 86_400 });
  c.set(VID, vid, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 365 * 86_400 });
  return NextResponse.json({ sessionId: sid, fresh });
}
