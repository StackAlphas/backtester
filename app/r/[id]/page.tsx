'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { BacktestReport, TradeResult } from '@/lib/backtest/types';

const fmtX = (n: number) => `${n.toFixed(2)}×`;
const fmtPct = (n: number) => `${(n * 100).toFixed(0)}%`;
const fmtUsd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toFixed(2)}`;

interface SavedRun { report: BacktestReport; label: string; savedAt: number }

export default function Page() {
  return (
    <Suspense fallback={<div className="root"><style>{CSS}</style><main className="wrap"><p className="dim">Loading…</p></main></div>}>
      <SavedRunView />
    </Suspense>
  );
}

function SavedRunView() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [data, setData] = useState<SavedRun | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    if (!id) return;
    fetch(`/api/runs/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { setData(j); setState('ready'); })
      .catch(() => setState('missing'));
  }, [id]);

  const r = data?.report;
  const score = r && r.meanPaperPeak > 0 ? Math.max(0, Math.min(100, Math.round((r.meanRealizedMultiple / r.meanPaperPeak) * 100))) : 0;
  const tone = score >= 66 ? 'good' : score >= 33 ? 'warn' : 'bad';

  return (
    <div className="root">
      <style>{CSS}</style>
      <main className="wrap">
        <header className="head">
          <a className="brand" href="/">
            <span className="logo">S</span>
            <span><b>Stack Alpha</b> · saved result</span>
          </a>
          <a className="btn" href="/">Run your own →</a>
        </header>

        {state === 'loading' && <p className="dim">Loading saved result…</p>}
        {state === 'missing' && <p className="dim">This saved result wasn&apos;t found (snapshots are per-deployment).</p>}

        {state === 'ready' && r && (
          <>
            <h1>{data?.label}</h1>
            <div className="reality">
              <div className="score">
                <div className={`num tone-${tone}`}>{score}<span>/100</span></div>
                <div className="score-l">Reality Score</div>
                <div className="score-s">share of the paper peak you could actually bank</div>
              </div>
              <div className="bars">
                <div className="rb"><span>On paper</span><b>{fmtX(r.meanPaperPeak)}</b></div>
                <div className="track"><div className={`fill tone-${tone}`} style={{ width: `${score}%` }} /></div>
                <div className="rb"><span>Actually banked</span><b>{fmtX(r.meanRealizedMultiple)}</b></div>
                <div className="delta">Survivorship gap <b className="tone-bad">−{Math.abs(r.survivorshipDelta).toFixed(2)}×</b></div>
              </div>
            </div>

            <div className="tiles">
              <Tile l="Win rate" v={fmtPct(r.winRate)} s={`${r.resolved} resolved`} />
              <Tile l="Mean realized" v={fmtX(r.meanRealized)} s={`median ${fmtX(r.medianRealized)}`} />
              <Tile l="Total PnL" v={fmtUsd(r.totalPnlUsd)} s={`$${r.ruleSet.tradeUsd}/trade`} />
              <Tile l="Max drawdown" v={`${r.maxDrawdownPct.toFixed(0)}%`} s="peak-to-trough" />
              <Tile l="Unsellable winners" v={String(r.unsellableWinners)} s="2× on paper, couldn't exit" />
            </div>

            <div className="card">
              <div className="ct">Trades · {r.resolved} resolved · {r.skippedNoData} no data</div>
              <Table trades={r.trades} />
            </div>
            <p className="foot">{r.dataSource} · saved {new Date(data!.savedAt).toLocaleString()} · Market data by Coingecko. Not financial advice.</p>
          </>
        )}
      </main>
    </div>
  );
}

function Tile({ l, v, s }: { l: string; v: string; s: string }) {
  return <div className="tile"><span className="tl">{l}</span><span className="tv">{v}</span><span className="ts">{s}</span></div>;
}

function Table({ trades }: { trades: TradeResult[] }) {
  const rows = [...trades].sort((a, b) => b.paperPeakMultiple - a.paperPeakMultiple);
  return (
    <div className="tw">
      <table>
        <thead><tr><th>Token</th><th className="n">Paper</th><th className="n">Realized</th><th>Exit</th><th className="n">PnL</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td>{t.symbol || t.tokenAddress.slice(0, 6)}</td>
              <td className="n">{t.candles ? fmtX(t.paperPeakMultiple) : '-'}</td>
              <td className="n">{t.candles ? fmtX(t.realizedMultiple) : '-'}</td>
              <td>{t.exitReason.replace('_', ' ')}{!t.sellable && t.candles ? ' ⚠' : ''}</td>
              <td className={`n ${t.pnlUsd >= 0 ? 'good' : 'bad'}`}>{t.candles ? fmtUsd(t.pnlUsd) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CSS = `
.root{color-scheme:dark;--bg:#0a0b0a;--elev:#121412;--bd:rgba(255,255,255,.08);--tx:#e8ebe6;--dim:#9aa09a;--faint:#636963;
--acc:#8bf24d;--good:#58c964;--bad:#eb6263;--warn:#f0b429;--mono:ui-monospace,Menlo,Consolas,monospace;
background:var(--bg);color:var(--tx);min-height:100vh;font-family:ui-sans-serif,system-ui,sans-serif;letter-spacing:-.01em;}
.wrap{max-width:900px;margin:0 auto;padding:28px 22px 70px;}
.head{display:flex;justify-content:space-between;align-items:center;margin-bottom:32px;}
.brand{display:flex;align-items:center;gap:10px;color:var(--tx);text-decoration:none;font-size:15px;}
.logo{width:34px;height:34px;border-radius:10px;background:var(--acc);color:#0a0f06;display:grid;place-items:center;font-weight:800;}
.btn{background:var(--acc);color:#0a0f06;text-decoration:none;font-weight:650;border-radius:10px;padding:9px 15px;font-size:14px;}
h1{font-size:26px;font-weight:680;margin:0 0 18px;letter-spacing:-.02em;}
.dim{color:var(--dim);}
.reality{display:flex;gap:26px;align-items:center;flex-wrap:wrap;background:var(--elev);border:1px solid var(--bd);border-radius:16px;padding:24px;margin-bottom:16px;}
.score{text-align:center;min-width:150px;}
.num{font-family:var(--mono);font-size:58px;font-weight:720;line-height:1;}
.num span{font-size:19px;color:var(--faint);}
.score-l{font-weight:600;margin-top:6px;}.score-s{font-size:12px;color:var(--dim);max-width:170px;margin:4px auto 0;}
.bars{flex:1;min-width:240px;}
.rb{display:flex;justify-content:space-between;font-size:14px;color:var(--dim);margin:3px 0;}
.rb b{font-family:var(--mono);color:var(--tx);}
.track{height:12px;border-radius:999px;background:var(--bg);border:1px solid var(--bd);overflow:hidden;margin:8px 0;}
.fill{height:100%;}.fill.tone-good{background:var(--good);}.fill.tone-warn{background:var(--warn);}.fill.tone-bad{background:var(--bad);}
.delta{margin-top:12px;font-size:14px;}
.tone-good{color:var(--good);}.tone-bad{color:var(--bad);}.tone-warn{color:var(--warn);}
.good{color:var(--good);}.bad{color:var(--bad);}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px;}
.tile{background:var(--elev);border:1px solid var(--bd);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:5px;}
.tl{font-size:12.5px;color:var(--dim);}.tv{font-size:26px;font-weight:650;font-family:var(--mono);}.ts{font-size:11.5px;color:var(--faint);}
.card{background:var(--elev);border:1px solid var(--bd);border-radius:16px;padding:20px;}
.ct{font-size:15px;font-weight:600;margin-bottom:8px;}
.tw{overflow-x:auto;}table{width:100%;border-collapse:collapse;font-size:13.5px;}
th,td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--bd);white-space:nowrap;}
th{color:var(--faint);font-weight:500;font-size:11.5px;text-transform:uppercase;}
.n{text-align:right;font-family:var(--mono);}
.foot{color:var(--faint);font-size:12px;margin-top:16px;}
`;
