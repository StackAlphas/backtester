'use client';

import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_RULESET } from '@/lib/ruleset';
import type { BacktestReport, RuleSet, TradeResult } from '@/lib/backtest/types';

const RULE_FIELDS: { key: keyof RuleSet; label: string; group: 'entry' | 'exit' | 'fills' }[] = [
  { key: 'tpPct', label: 'Take-profit %', group: 'exit' },
  { key: 'slPct', label: 'Stop-loss %', group: 'exit' },
  { key: 'trailPct', label: 'Trailing %', group: 'exit' },
  { key: 'maxHoldDays', label: 'Max hold (days)', group: 'exit' },
  { key: 'tradeUsd', label: 'Trade size $', group: 'fills' },
  { key: 'swapFeeBps', label: 'Swap fee bps', group: 'fills' },
];

const fmtX = (n: number) => `${n.toFixed(2)}×`;
const fmtPct = (n: number) => `${(n * 100).toFixed(0)}%`;
const fmtUsd = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;

export default function Home() {
  const [rules, setRules] = useState<RuleSet>(DEFAULT_RULESET);
  const [limit, setLimit] = useState(40);
  const [report, setReport] = useState<BacktestReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch('/api/backtest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rules, limit }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setReport(await r.json());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'failed');
    } finally {
      setLoading(false);
    }
  }, [rules, limit]);

  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="viz-root">
      <style>{CSS}</style>
      <main className="wrap">
        <header className="head">
          <div>
            <h1>Stack Alpha Backtester</h1>
            <p className="sub">
              Survivorship-bias-free strategy validation on Solana. Replays real scanner calls over
              Coingecko onchain history — including pools that have since died — and charges honest
              fees &amp; slippage.
            </p>
          </div>
          <span className="attr">Data by Coingecko</span>
        </header>

        <section className="controls">
          {RULE_FIELDS.map((f) => (
            <label key={f.key} className="ctrl">
              <span>{f.label}</span>
              <input
                type="number"
                value={rules[f.key]}
                onChange={(e) =>
                  setRules((r) => ({ ...r, [f.key]: Number(e.target.value) }))
                }
              />
            </label>
          ))}
          <label className="ctrl">
            <span>Calls to run</span>
            <input
              type="number"
              value={limit}
              min={1}
              max={372}
              onChange={(e) => setLimit(Number(e.target.value))}
            />
          </label>
          <button className="run" onClick={run} disabled={loading}>
            {loading ? 'Running…' : 'Run backtest'}
          </button>
        </section>

        {err && <p className="err">Error: {err}</p>}

        {report && (
          <>
            <section className="kpis">
              <Kpi
                label="Survivorship delta"
                value={`${report.survivorshipDelta >= 0 ? '+' : ''}${report.survivorshipDelta.toFixed(2)}×`}
                tone="critical"
                hint={`paper ${fmtX(report.meanPaperPeak)} vs real ${fmtX(report.meanRealizedMultiple)}`}
              />
              <Kpi label="Win rate" value={fmtPct(report.winRate)} tone="neutral" hint={`${report.resolved} resolved trades`} />
              <Kpi
                label="Mean realized"
                value={fmtX(report.meanRealized)}
                tone={report.meanRealized >= 1 ? 'good' : 'critical'}
                hint={`median ${fmtX(report.medianRealized)}`}
              />
              <Kpi
                label="Total PnL"
                value={fmtUsd(report.totalPnlUsd)}
                tone={report.totalPnlUsd >= 0 ? 'good' : 'critical'}
                hint={`on $${rules.tradeUsd}/trade`}
              />
              <Kpi label="Max drawdown" value={`${report.maxDrawdownPct.toFixed(0)}%`} tone="neutral" hint="peak-to-trough" />
              <Kpi
                label="Unsellable 'winners'"
                value={String(report.unsellableWinners)}
                tone="critical"
                hint="hit 2× on paper, couldn't exit"
              />
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Paper peak vs. realized — every trade</h2>
                <p className="sub">
                  Each dot is one call. The diagonal is break-even honesty (realized = paper peak).
                  Every dot below it is value the chart showed but you couldn&apos;t bank.
                </p>
              </div>
              <Scatter trades={report.trades.filter((t) => t.candles > 0)} />
              <Legend />
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Trades ({report.resolved} resolved · {report.skippedNoData} no data)</h2>
                <p className="sub">
                  Assumptions: entry at the real alert time &amp; recorded price; intrabar ties resolve
                  stop-first (conservative); exit liquidity scales with price; unsellable ⇒ ~0 recovered.
                </p>
              </div>
              <TradeTable trades={report.trades} />
            </section>

            <footer className="foot">
              Universe: {report.universe.totalCandidatesLogged.toLocaleString()} candidates logged ·{' '}
              {report.universe.calls} became calls. {report.dataSource}. Generated{' '}
              {new Date(report.generatedAt).toLocaleString()}.
            </footer>
          </>
        )}
      </main>
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone: 'good' | 'critical' | 'neutral';
}) {
  return (
    <div className="kpi">
      <span className="kpi-label">{label}</span>
      <span className={`kpi-value tone-${tone}`}>{value}</span>
      <span className="kpi-hint">{hint}</span>
    </div>
  );
}

const EXIT_COLOR: Record<string, string> = {
  take_profit: 'var(--good)',
  stop_loss: 'var(--series-1)',
  trailing_stop: 'var(--series-1)',
  rug: 'var(--critical)',
  unresolved: 'var(--text-secondary)',
};

function Scatter({ trades }: { trades: TradeResult[] }) {
  const W = 720;
  const H = 440;
  const pad = 48;
  const maxV = Math.max(
    2.2,
    ...trades.map((t) => Math.max(t.paperPeakMultiple, t.realizedMultiple))
  );
  const lo = 0;
  const x = (v: number) => pad + ((v - lo) / (maxV - lo)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - lo) / (maxV - lo)) * (H - pad * 2);
  const ticks = [0, 1, 2, Math.ceil(maxV)].filter((v, i, a) => a.indexOf(v) === i && v <= maxV);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="scatter" role="img" aria-label="Paper peak vs realized multiple per trade">
      {/* grid + ticks */}
      {ticks.map((t) => (
        <g key={`gx${t}`}>
          <line x1={x(t)} y1={pad} x2={x(t)} y2={H - pad} stroke="var(--grid)" />
          <text x={x(t)} y={H - pad + 18} className="tick" textAnchor="middle">{t}×</text>
        </g>
      ))}
      {ticks.map((t) => (
        <g key={`gy${t}`}>
          <line x1={pad} y1={y(t)} x2={W - pad} y2={y(t)} stroke="var(--grid)" />
          <text x={pad - 10} y={y(t) + 4} className="tick" textAnchor="end">{t}×</text>
        </g>
      ))}
      {/* break-even honesty diagonal (y = x) */}
      <line x1={x(lo)} y1={y(lo)} x2={x(maxV)} y2={y(maxV)} stroke="var(--baseline)" strokeDasharray="4 4" />
      <text x={x(maxV) - 4} y={y(maxV) + 16} className="tick" textAnchor="end">realized = paper</text>
      {/* break-even 1x line */}
      <line x1={pad} y1={y(1)} x2={W - pad} y2={y(1)} stroke="var(--baseline)" />
      {/* axis labels */}
      <text x={W / 2} y={H - 8} className="axis" textAnchor="middle">paper peak multiple →</text>
      <text x={14} y={H / 2} className="axis" textAnchor="middle" transform={`rotate(-90 14 ${H / 2})`}>realized multiple →</text>
      {/* points */}
      {trades.map((t) => (
        <circle
          key={t.id}
          cx={x(t.paperPeakMultiple)}
          cy={y(Math.max(0, t.realizedMultiple))}
          r={5}
          fill={EXIT_COLOR[t.exitReason] ?? 'var(--series-1)'}
          fillOpacity={0.85}
          stroke="var(--surface-1)"
          strokeWidth={1}
        >
          <title>
            {(t.symbol || t.tokenAddress.slice(0, 6))} — paper {fmtX(t.paperPeakMultiple)}, realized{' '}
            {fmtX(t.realizedMultiple)} ({t.exitReason}{t.sellable ? '' : ', unsellable'})
          </title>
        </circle>
      ))}
    </svg>
  );
}

function Legend() {
  const items = [
    { c: 'var(--good)', l: 'Take-profit (2×)' },
    { c: 'var(--series-1)', l: 'Stop / trailing' },
    { c: 'var(--critical)', l: 'Rug / unsellable' },
  ];
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.l}>
          <i style={{ background: i.c }} /> {i.l}
        </span>
      ))}
    </div>
  );
}

function TradeTable({ trades }: { trades: TradeResult[] }) {
  const rows = [...trades].sort((a, b) => b.paperPeakMultiple - a.paperPeakMultiple);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th className="num">Paper peak</th>
            <th className="num">Realized</th>
            <th>Exit</th>
            <th className="num">Fee</th>
            <th className="num">Slippage</th>
            <th className="num">PnL</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td>{t.symbol || t.tokenAddress.slice(0, 6)}</td>
              <td className="num">{t.candles ? fmtX(t.paperPeakMultiple) : '—'}</td>
              <td className="num">{t.candles ? fmtX(t.realizedMultiple) : '—'}</td>
              <td>
                <span className="tag" style={{ color: EXIT_COLOR[t.exitReason] }}>
                  {t.exitReason.replace('_', ' ')}
                  {!t.sellable && t.candles ? ' ⚠' : ''}
                </span>
              </td>
              <td className="num">{t.candles ? fmtUsd(t.feeUsd) : '—'}</td>
              <td className="num">{t.candles ? fmtUsd(t.slippageUsd) : '—'}</td>
              <td className={`num ${t.pnlUsd >= 0 ? 'pos' : 'neg'}`}>
                {t.candles ? fmtUsd(t.pnlUsd) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CSS = `
.viz-root{color-scheme:dark;--surface-1:#191919;--plane:#0b0b0b;--text-primary:#efefef;--text-secondary:#9c9c9c;
--series-1:#338ced;--good:#53c556;--critical:#eb6263;--warning:#fbb315;--grid:#303030;--baseline:#474747;
--border:rgba(255,255,255,0.10);background:var(--plane);color:var(--text-primary);min-height:100vh;
font-family:system-ui,-apple-system,"Segoe UI",sans-serif;}
.wrap{max-width:1040px;margin:0 auto;padding:32px 20px 64px;}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:28px;}
.head h1{font-size:26px;font-weight:650;margin:0 0 6px;}
.sub{color:var(--text-secondary);font-size:14px;line-height:1.5;margin:0;max-width:640px;}
.attr{color:var(--text-secondary);font-size:12px;white-space:nowrap;border:1px solid var(--border);padding:5px 10px;border-radius:999px;}
.controls{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;background:var(--surface-1);border:1px solid var(--border);border-radius:14px;padding:16px;margin-bottom:24px;}
.ctrl{display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--text-secondary);}
.ctrl input{width:92px;background:var(--plane);border:1px solid var(--border);color:var(--text-primary);border-radius:8px;padding:7px 9px;font-size:14px;font-variant-numeric:tabular-nums;}
.run{margin-left:auto;background:var(--series-1);color:#fff;border:0;border-radius:9px;padding:11px 20px;font-size:14px;font-weight:600;cursor:pointer;}
.run:disabled{opacity:.55;cursor:default;}
.err{color:var(--critical);}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:24px;}
.kpi{background:var(--surface-1);border:1px solid var(--border);border-radius:14px;padding:16px 16px 14px;display:flex;flex-direction:column;gap:6px;}
.kpi-label{font-size:12px;color:var(--text-secondary);}
.kpi-value{font-size:27px;font-weight:650;letter-spacing:-.01em;}
.kpi-hint{font-size:11px;color:var(--text-secondary);}
.tone-good{color:var(--good);}.tone-critical{color:var(--critical);}.tone-neutral{color:var(--text-primary);}
.panel{background:var(--surface-1);border:1px solid var(--border);border-radius:16px;padding:20px;margin-bottom:24px;}
.panel-head{margin-bottom:14px;}
.panel-head h2{font-size:17px;font-weight:600;margin:0 0 6px;}
.scatter{width:100%;height:auto;display:block;}
.tick{fill:var(--text-secondary);font-size:11px;font-variant-numeric:tabular-nums;}
.axis{fill:var(--text-secondary);font-size:12px;}
.legend{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px;font-size:12px;color:var(--text-secondary);}
.legend i{display:inline-block;width:10px;height:10px;border-radius:50%;vertical-align:middle;margin-right:4px;}
.table-wrap{overflow-x:auto;}
table{width:100%;border-collapse:collapse;font-size:13px;}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border);white-space:nowrap;}
th{color:var(--text-secondary);font-weight:500;font-size:12px;}
.num{text-align:right;font-variant-numeric:tabular-nums;}
.pos{color:var(--good);}.neg{color:var(--critical);}
.tag{font-size:12px;}
.foot{color:var(--text-secondary);font-size:12px;line-height:1.6;}
`;
