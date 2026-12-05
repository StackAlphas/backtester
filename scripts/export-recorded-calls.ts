/**
 * ONE-OFF exporter — NOT part of the running app.
 *
 * Produces `data/recorded-calls.json`: the real calls our live Stack Alpha scanner fired,
 * read from its Postgres (Neon) `launch_candidates` table. That table logs EVERY candidate
 * the scanner saw at discovery time (watching / alerted / rejected), not just survivors —
 * which is what makes the backtest universe free of survivorship bias.
 *
 * Usage (run once, against the scanner's DB — requires `pg`):
 *   DATABASE_URL=postgres://... npx tsx scripts/export-recorded-calls.ts
 *
 * The committed snapshot was generated this way; the app itself never touches the DB.
 */
import { writeFileSync } from 'node:fs';
import pg from 'pg';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL required');
  const pool = new pg.Pool({ connectionString: url });

  const stats = (
    await pool.query(`
      select count(*) total,
        count(*) filter (where status in ('alerted','closed')) calls,
        count(*) filter (where status = 'rejected') rejected,
        count(*) filter (where status = 'watching') watching,
        min(first_seen_at) first_seen, max(first_seen_at) last_seen
      from launch_candidates`)
  ).rows[0];

  const { rows } = await pool.query(`
    select id, token_address, symbol, name, pool_address, dex,
      pool_created_at, first_seen_at, alerted_at,
      liquidity_usd, volume_24h_usd, fdv_usd, price_usd, price_at_alert,
      holder_count, top10_pct, status, peak_multiple, reported_multiple
    from launch_candidates
    where alerted_at is not null
    order by alerted_at asc`);

  const calls = rows.map((r) => ({
    id: Number(r.id),
    tokenAddress: r.token_address,
    symbol: r.symbol,
    name: r.name,
    poolAddress: r.pool_address,
    dex: r.dex,
    poolCreatedAt: r.pool_created_at,
    firstSeenAt: r.first_seen_at,
    alertedAt: r.alerted_at,
    liquidityUsd: Number(r.liquidity_usd),
    volume24hUsd: Number(r.volume_24h_usd),
    fdvUsd: Number(r.fdv_usd),
    priceUsd: Number(r.price_usd),
    priceAtAlert: r.price_at_alert == null ? null : Number(r.price_at_alert),
    holderCount: Number(r.holder_count),
    top10Pct: Number(r.top10_pct),
    status: r.status,
    peakMultiple: Number(r.peak_multiple),
    reportedMultiple: Number(r.reported_multiple),
  }));

  const out = {
    exportedAt: new Date().toISOString(),
    source: 'Stack Alpha scanner — launch_candidates (Neon, read-only)',
    note: 'Bias-free: the scanner logged every candidate it saw, not just survivors. These are the real CALLS it fired (have alerted_at + price_at_alert).',
    universe: {
      totalCandidatesLogged: Number(stats.total),
      calls: Number(stats.calls),
      rejected: Number(stats.rejected),
      watching: Number(stats.watching),
      firstSeen: stats.first_seen,
      lastSeen: stats.last_seen,
    },
    callsCount: calls.length,
    calls,
  };
  writeFileSync('data/recorded-calls.json', JSON.stringify(out, null, 2));
  console.log(`wrote data/recorded-calls.json — ${calls.length} calls, universe ${stats.total}`);
  await pool.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
