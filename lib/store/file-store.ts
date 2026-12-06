import fs from 'node:fs';
import path from 'node:path';

/**
 * Minimal file-backed store under .data/ (gitignored). Good enough for a single-instance local
 * product; swap for Neon/KV in production (same function surface). Holds sessions, activity events,
 * and saved runs. Sensitive fields (IP, precise geo) are stored already-encrypted by the caller.
 */

const DIR = path.join(process.cwd(), '.data');
const SESSIONS = path.join(DIR, 'sessions.json');
const EVENTS = path.join(DIR, 'events.ndjson');
const RUNS = path.join(DIR, 'runs');

function ensureDir(d: string) {
  fs.mkdirSync(d, { recursive: true });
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

export function readSessions(): Record<string, SessionRecord> {
  try {
    return JSON.parse(fs.readFileSync(SESSIONS, 'utf8'));
  } catch {
    return {};
  }
}

export function upsertSession(id: string, patch: Partial<SessionRecord>): SessionRecord {
  const all = readSessions();
  const now = Date.now();
  const existing = all[id];
  all[id] = { ...(existing ?? {}), ...patch, id, createdAt: existing?.createdAt ?? now, lastSeenAt: now };
  ensureDir(DIR);
  fs.writeFileSync(SESSIONS, JSON.stringify(all));
  return all[id];
}

// ---- Events ----
export interface EventRecord {
  ts: number;
  sessionId: string;
  type: string;
  payload?: unknown;
  ipEnc?: string;
}

export function appendEvent(ev: EventRecord) {
  ensureDir(DIR);
  fs.appendFileSync(EVENTS, JSON.stringify(ev) + '\n');
}

export function readEvents(limit = 1000): EventRecord[] {
  try {
    const lines = fs.readFileSync(EVENTS, 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

// ---- Saved runs (/r/<id>) ----
export function saveRun(id: string, data: unknown) {
  ensureDir(RUNS);
  fs.writeFileSync(path.join(RUNS, `${id}.json`), JSON.stringify(data));
}

export function getRun(id: string): unknown | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(RUNS, `${id.replace(/[^a-zA-Z0-9_-]/g, '')}.json`), 'utf8'));
  } catch {
    return null;
  }
}
