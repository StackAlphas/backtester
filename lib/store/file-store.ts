import { neon } from '@neondatabase/serverless';

/**
 * Neon Postgres store for sessions, activity events, and saved-run snapshots. Uses the Neon
 * serverless (HTTP) driver — ideal for Next.js route handlers (stateless, no pool to manage).
 * Schema is created on first use. Sensitive fields (IP, precise geo) arrive already encrypted.
 */

let _sql: ReturnType<typeof neon> | null = null;
function db() {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    _sql = neon(url);
  }
  return _sql;
}

let schemaReady: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    const sql = db();
    schemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS sessions (
        id text PRIMARY KEY, visitor_id text, wallet text, ip_enc text,
        country text, region text, city text, geo jsonb, geo_permission text,
        user_agent text, created_at bigint, last_seen_at bigint)`;
      await sql`CREATE TABLE IF NOT EXISTS events (
        id bigserial PRIMARY KEY, ts bigint, session_id text, type text, payload jsonb, ip_enc text)`;
      await sql`CREATE TABLE IF NOT EXISTS saved_runs (
        id text PRIMARY KEY, data jsonb, saved_at bigint)`;
    })().catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

// ---- Sessions ----
export interface SessionRecord {
  id: string;
  visitorId?: string;
  wallet?: string | null;
  ipEnc?: string;
  country?: string | null;
  region?: string | null;
  city?: string | null;
  geo?: { latEnc: string; lngEnc: string; accuracyM: number | null; capturedAt: number } | null;
  geoPermission?: 'granted' | 'denied' | 'prompt';
  userAgent?: string | null;
  createdAt: number;
  lastSeenAt: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapSession(r: any): SessionRecord {
  return {
    id: r.id,
    visitorId: r.visitor_id ?? undefined,
    wallet: r.wallet ?? null,
    ipEnc: r.ip_enc ?? undefined,
    country: r.country ?? null,
    region: r.region ?? null,
    city: r.city ?? null,
    geo: r.geo ?? null,
    geoPermission: r.geo_permission ?? 'prompt',
    userAgent: r.user_agent ?? null,
    createdAt: Number(r.created_at),
    lastSeenAt: Number(r.last_seen_at),
  };
}

export async function upsertSession(id: string, patch: Partial<SessionRecord>): Promise<SessionRecord> {
  await ensureSchema();
  const sql = db();
  const ex = ((await sql`SELECT * FROM sessions WHERE id=${id}`) as any[])[0];
  const now = Date.now();
  const rec: SessionRecord = {
    id,
    visitorId: patch.visitorId ?? ex?.visitor_id ?? undefined,
    wallet: patch.wallet ?? ex?.wallet ?? null,
    ipEnc: patch.ipEnc ?? ex?.ip_enc ?? undefined,
    country: patch.country ?? ex?.country ?? null,
    region: patch.region ?? ex?.region ?? null,
    city: patch.city ?? ex?.city ?? null,
    geo: patch.geo ?? ex?.geo ?? null,
    geoPermission: patch.geoPermission ?? ex?.geo_permission ?? 'prompt',
    userAgent: patch.userAgent ?? ex?.user_agent ?? null,
    createdAt: Number(ex?.created_at ?? now),
    lastSeenAt: now,
  };
  await sql`INSERT INTO sessions (id,visitor_id,wallet,ip_enc,country,region,city,geo,geo_permission,user_agent,created_at,last_seen_at)
    VALUES (${rec.id},${rec.visitorId ?? null},${rec.wallet ?? null},${rec.ipEnc ?? null},${rec.country},${rec.region},${rec.city},${rec.geo ? JSON.stringify(rec.geo) : null},${rec.geoPermission},${rec.userAgent},${rec.createdAt},${rec.lastSeenAt})
    ON CONFLICT (id) DO UPDATE SET visitor_id=EXCLUDED.visitor_id, wallet=EXCLUDED.wallet, ip_enc=EXCLUDED.ip_enc, country=EXCLUDED.country, region=EXCLUDED.region, city=EXCLUDED.city, geo=EXCLUDED.geo, geo_permission=EXCLUDED.geo_permission, user_agent=EXCLUDED.user_agent, last_seen_at=EXCLUDED.last_seen_at`;
  return rec;
}

export async function readSessions(): Promise<Record<string, SessionRecord>> {
  await ensureSchema();
  const rows = (await db()`SELECT * FROM sessions`) as any[];
  const out: Record<string, SessionRecord> = {};
  for (const r of rows) out[r.id] = mapSession(r);
  return out;
}

// ---- Events ----
export interface EventRecord {
  ts: number;
  sessionId: string;
  type: string;
  payload?: unknown;
  ipEnc?: string;
}

export async function appendEvent(ev: EventRecord): Promise<void> {
  await ensureSchema();
  await db()`INSERT INTO events (ts,session_id,type,payload,ip_enc)
    VALUES (${ev.ts},${ev.sessionId},${ev.type},${ev.payload != null ? JSON.stringify(ev.payload) : null},${ev.ipEnc ?? null})`;
}

export async function readEvents(limit = 1000): Promise<EventRecord[]> {
  await ensureSchema();
  const rows = (await db()`SELECT ts,session_id,type,payload,ip_enc FROM events ORDER BY id DESC LIMIT ${limit}`) as any[];
  return rows.reverse().map((r) => ({ ts: Number(r.ts), sessionId: r.session_id, type: r.type, payload: r.payload, ipEnc: r.ip_enc ?? undefined }));
}

// ---- Saved runs (/r/<id>) ----
export async function saveRun(id: string, data: unknown): Promise<void> {
  await ensureSchema();
  await db()`INSERT INTO saved_runs (id,data,saved_at) VALUES (${id},${JSON.stringify(data)},${Date.now()})
    ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data, saved_at=EXCLUDED.saved_at`;
}

export async function getRun(id: string): Promise<unknown | null> {
  await ensureSchema();
  const clean = id.replace(/[^a-zA-Z0-9_-]/g, '');
  const rows = (await db()`SELECT data FROM saved_runs WHERE id=${clean}`) as any[];
  return rows[0]?.data ?? null;
}
