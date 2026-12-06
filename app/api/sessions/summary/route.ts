import { NextResponse } from 'next/server';
import { readSessions, readEvents } from '@/lib/store/file-store';
import { decryptField } from '@/lib/privacy/crypto';

// Internal analytics view. Gated by ADMIN_TOKEN (sensitive: decrypts IP + precise geo). If the env
// token is unset, the endpoint is disabled so PII is never served publicly.
export async function GET(req: Request) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return NextResponse.json({ error: 'analytics view disabled (set ADMIN_TOKEN)' }, { status: 403 });
  if (new URL(req.url).searchParams.get('token') !== token) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const sessions = Object.values(await readSessions());
  const events = await readEvents();
  const eventCounts: Record<string, number> = {};
  for (const e of events) eventCounts[e.type] = (eventCounts[e.type] ?? 0) + 1;

  const recent = sessions
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
    .slice(0, 50)
    .map((s) => ({
      id: s.id,
      visitorId: s.visitorId,
      wallet: s.wallet ?? null,
      ip: s.ipEnc ? decryptField(s.ipEnc) : null,
      coarseGeo: [s.city, s.region, s.country].filter(Boolean).join(', ') || null,
      preciseGeo: s.geo ? { lat: Number(decryptField(s.geo.latEnc)), lng: Number(decryptField(s.geo.lngEnc)), accuracyM: s.geo.accuracyM } : null,
      geoPermission: s.geoPermission ?? 'prompt',
      userAgent: s.userAgent ?? null,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
    }));

  return NextResponse.json({ totalSessions: sessions.length, totalEvents: events.length, eventCounts, recent });
}
