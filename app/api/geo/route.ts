import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { upsertSession } from '@/lib/store/file-store';
import { encryptField } from '@/lib/privacy/crypto';

// Attach precise browser geolocation (lat/lng) to the session, encrypted at rest. Only called by
// the client after the user accepts the permission prompt.
export async function POST(req: Request) {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) return NextResponse.json({ error: 'no session' }, { status: 400 });
  const { lat, lng, accuracy } = await req.json().catch(() => ({}));
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return NextResponse.json({ error: 'lat/lng required' }, { status: 400 });
  }
  await upsertSession(sid, {
    geo: { latEnc: encryptField(String(lat)), lngEnc: encryptField(String(lng)), accuracyM: typeof accuracy === 'number' ? accuracy : null, capturedAt: Date.now() },
    geoPermission: 'granted',
  });
  return NextResponse.json({ ok: true });
}
