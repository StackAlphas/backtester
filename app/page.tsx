'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_RULESET, SCREEN_RULES, mergeRuleSet } from '@/lib/ruleset';
import type { BacktestReport, RuleSet, TradeResult } from '@/lib/backtest/types';
import type { LpPoolPlan } from '@/lib/lp/planner';
import type { FundingReport } from '@/lib/derivatives/funding';
import type { SwapQuote } from '@/lib/swap/jupiter';
import type { BacktestScreen, PassedToken } from '@/lib/discovery/backtest-screen';

type MaxAge = '24h' | '7d' | '2w' | '1m';

interface Check { label: string; pass: boolean; detail: string }
interface Survivor {
  poolAddress: string;
  mint: string;
  symbol: string;
  name: string;
  ageDays: number | null;
  uniqueTraders24h: number;
  liquidityUsd: number;
  priceChange24hPct: number;
  gtScore: number | null;
  checks: Check[];
}
interface DiscoveryResult {
  maxAge: MaxAge;
  scanned: number;
  qualified: number;
  top: Survivor[];
  dataSource: string;
  generatedAt: string;
}

interface SweepCell {
  tpPct: number; slPct: number; winRate: number;
  medianRealized: number; totalPnlUsd: number; survivorshipDelta: number; resolved: number;
}
interface SweepResult {
  tpValues: number[]; slValues: number[]; cells: SweepCell[];
  best: SweepCell | null; generatedAt: string; dataSource: string;
}

interface ExecTrade {
  ts: number; kind: 'buy' | 'sell'; tokenAddress: string; dex: string;
  fillPriceUsd: number; marketPriceUsd: number; slippageBps: number; hiddenCostUsd: number; volumeUsd: number;
}
interface ExecReport {
  wallet: string; analyzed: number; priced: number; totalVolumeUsd: number;
  totalHiddenCostUsd: number; avgSlippageBps: number; trades: ExecTrade[]; generatedAt: string; dataSource: string;
}

const RULE_FIELDS: { key: keyof RuleSet; label: string; hint: string }[] = [
  { key: 'tpPct', label: 'Take-profit', hint: '%' },
  { key: 'slPct', label: 'Stop-loss', hint: '%' },
  { key: 'trailPct', label: 'Trailing', hint: '%' },
  { key: 'maxHoldDays', label: 'Max hold', hint: 'days' },
  { key: 'tradeUsd', label: 'Trade size', hint: '$' },
  { key: 'swapFeeBps', label: 'Swap fee', hint: 'bps' },
];
const ENTRY_FIELDS: { key: keyof RuleSet; label: string; hint: string }[] = [
  { key: 'minLiquidityUsd', label: 'Min liquidity', hint: '$' },
  { key: 'minVolume24hUsd', label: 'Min 24h vol', hint: '$' },
  { key: 'minHolders', label: 'Min holders', hint: '#' },
  { key: 'maxTop10Pct', label: 'Max top-10', hint: '%' },
  { key: 'minAgeMinutes', label: 'Min age', hint: 'min' },
  { key: 'maxAgeHours', label: 'Max age', hint: 'h' },
];
const AGES: MaxAge[] = ['24h', '7d', '2w', '1m'];
type TokenTab = 'passed' | 'survivors' | TokenFeed;
const TOKEN_TABS: { k: TokenTab; label: string }[] = [
  { k: 'passed', label: 'Backtested ✓' },
  { k: 'survivors', label: 'Survivors' },
  { k: 'trending', label: 'Trending' },
  { k: 'new', label: 'New' },
  { k: 'top', label: 'Top volume' },
  { k: 'stocks', label: 'Stocks' },
];
const PRESETS: { k: string; hint: string; r: Partial<RuleSet> }[] = [
  { k: 'Safer', hint: 'tighter stops, shorter hold', r: { tpPct: 50, slPct: 15, trailPct: 25, maxHoldDays: 7 } },
  { k: 'Balanced', hint: 'a sensible default', r: { tpPct: 100, slPct: 25, trailPct: 40, maxHoldDays: 14 } },
  { k: 'Degen', hint: 'let winners run', r: { tpPct: 400, slPct: 70, trailPct: 90, maxHoldDays: 14 } },
];
const PREMIUM_ALERT_PCT = 1;
const FUNDING_COIN_OPTS = ['SOL', 'BTC', 'ETH'] as const;

const fmtX = (n: number) => `${n.toFixed(2)}×`;
const fmtPct = (n: number) => `${(n * 100).toFixed(0)}%`;
const fmtUsd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toFixed(2)}`;
const compact = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}k` : `$${n.toFixed(0)}`;
const fmtPctC = (n: number) => {
  const a = Math.abs(n);
  return a >= 1000 ? `${(n / 1000).toFixed(1)}k%` : `${n.toFixed(a >= 100 ? 0 : 1)}%`;
};

const API = process.env.NEXT_PUBLIC_API_URL ?? '';

const fmtPrice = (n: number) => (n >= 1 ? `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `$${n > 0 ? n.toPrecision(3) : '0'}`);
const fmtAge = (days: number | null) => {
  if (days == null) return '-';
  const h = days * 24;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 24) return `${Math.round(h)}h`;
  return days < 10 ? `${days.toFixed(1)}d` : `${Math.round(days)}d`;
};

type TokenFeed = 'new' | 'trending' | 'top' | 'stocks';
interface TokenRow {
  poolAddress: string; mint: string; symbol: string; name: string; imageUrl: string | null;
  priceUsd: number; priceChange1hPct: number; priceChange24hPct: number;
  volume24hUsd: number; fdvUsd: number; liquidityUsd: number; uniqueTraders24h: number; ageDays: number | null;
}

function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function toCsv(report: BacktestReport): string {
  const head = ['token', 'mint', 'pool', 'paperPeak', 'realized', 'exit', 'sellable', 'feeUsd', 'slippageUsd', 'pnlUsd', 'candles'];
  const rows = report.trades.map((t) =>
    [t.symbol ?? '', t.tokenAddress, t.poolAddress, t.paperPeakMultiple, t.realizedMultiple, t.exitReason, t.sellable, t.feeUsd, t.slippageUsd, t.pnlUsd, t.candles]
      .map((v) => `${v}`.replace(/,/g, ';'))
      .join(',')
  );
  return [head.join(','), ...rows].join('\n');
}

export default function Home() {
  const [mode, setMode] = useState<'play' | 'pro'>('play');
  const [rules, setRules] = useState<RuleSet>(DEFAULT_RULESET);

  const [maxAge, setMaxAge] = useState<MaxAge>('7d');
  const [disco, setDisco] = useState<DiscoveryResult | null>(null);
  const [discoLoading, setDiscoLoading] = useState(false);
  const [discoErr, setDiscoErr] = useState<string | null>(null);

  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [tokenTab, setTokenTab] = useState<TokenTab>('passed');
  const [passed, setPassed] = useState<BacktestScreen | null>(null);
  const [passedLoading, setPassedLoading] = useState(false);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [tokenLive, setTokenLive] = useState(false);

  const [report, setReport] = useState<BacktestReport | null>(null);
  const [reportLabel, setReportLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [sweep, setSweep] = useState<SweepResult | null>(null);
  const [sweepLoading, setSweepLoading] = useState(false);

  const [lastUniverse, setLastUniverse] = useState<Record<string, unknown>>({ kind: 'snapshot' });
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const [wallet, setWallet] = useState<string | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const [walletCopied, setWalletCopied] = useState(false);
  const walletMenuRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<'backtest' | 'lp' | 'funding'>('backtest');
  const [stockRefs, setStockRefs] = useState<Record<string, { ticker: string; referenceUsd: number | null; asOf: string | null }>>({});
  const stockRefKey = useRef('');
  const [modal, setModal] = useState<'none' | 'result' | 'buy' | 'receive' | 'drill'>('none');
  const [solBalance, setSolBalance] = useState<number | null>(null);
  const [exec, setExec] = useState<ExecReport | null>(null);
  const [execLoading, setExecLoading] = useState(false);
  const [drill, setDrill] = useState<TradeResult | null>(null);
  const [consent, setConsent] = useState<'granted' | 'denied' | null>(null);
  const consentRef = useRef(false);

  useEffect(() => {
    const saved = typeof localStorage !== 'undefined' && localStorage.getItem('mode');
    if (saved === 'pro' || saved === 'play') setMode(saved);
  }, []);
  const setModeP = (m: 'play' | 'pro') => {
    setMode(m);
    try { localStorage.setItem('mode', m); } catch {}
  };

  const track = useCallback((type: string, payload?: Record<string, unknown>) => {
    if (!consentRef.current) return;
    try {
      fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true, body: JSON.stringify({ type, payload }) });
    } catch {}
  }, []);

  const requestGeo = useCallback(() => {
    if (!consentRef.current || typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        fetch('/api/geo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }) }).catch(() => {});
      },
      () => {},
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }, []);

  const bootstrapSession = useCallback(async () => {
    try { await fetch('/api/session', { method: 'POST' }); } catch {}
  }, []);

  const acceptConsent = useCallback(async () => {
    try { localStorage.setItem('analytics-consent', 'granted'); } catch {}
    consentRef.current = true;
    setConsent('granted');
    await bootstrapSession();
    requestGeo();
    track('page_view');
  }, [bootstrapSession, requestGeo, track]);

  const declineConsent = useCallback(() => {
    try { localStorage.setItem('analytics-consent', 'denied'); } catch {}
    setConsent('denied');
  }, []);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem('analytics-consent'); } catch {}
    if (saved === 'granted') {
      consentRef.current = true;
      setConsent('granted');
      bootstrapSession();
      requestGeo();
      track('page_view');
    } else if (saved === 'denied') {
      setConsent('denied');
    }
  }, [bootstrapSession, requestGeo, track]);

  const loadDiscovery = useCallback(async (age: MaxAge) => {
    setDiscoLoading(true);
    setDiscoErr(null);
    try {
      const r = await fetch(`${API}/api/discovery?maxAge=${age}`);
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      setDisco(j);
      track('discovery_view', { maxAge: age });
    } catch (e) {
      setDiscoErr(e instanceof Error ? e.message : 'discovery failed');
    } finally {
      setDiscoLoading(false);
    }
  }, [track]);

  useEffect(() => { loadDiscovery(maxAge); }, [maxAge, loadDiscovery]);

  useEffect(() => {
    if (tokenTab === 'survivors' || tokenTab === 'passed') return;
    setTokensLoading(true);
    setTokenLive(false);
    const es = new EventSource(`/api/tokens/stream?feed=${tokenTab}`);
    es.onmessage = (e) => {
      try {
        const j = JSON.parse(e.data);
        if (j.tokens) { setTokens(j.tokens); setTokensLoading(false); setTokenLive(true); }
      } catch {}
    };
    es.onerror = () => setTokenLive(false);
    track('token_explore', { feed: tokenTab });
    return () => es.close();
  }, [tokenTab, track]);

  useEffect(() => {
    if (tokenTab !== 'passed' || passed) return;
    setPassedLoading(true);
    fetch(`${API}/api/screen`)
      .then((r) => r.json())
      .then((j) => { if (!j.error) setPassed(j); })
      .catch(() => {})
      .finally(() => setPassedLoading(false));
  }, [tokenTab, passed]);

  useEffect(() => {
    if (tokenTab !== 'stocks' || !tokens.length) return;
    const syms = tokens.map((t) => t.symbol).filter(Boolean);
    const key = [...new Set(syms)].sort().join(',');
    if (key === stockRefKey.current) return;
    stockRefKey.current = key;
    let on = true;
    fetch(`${API}/api/stocks/premium?symbols=${encodeURIComponent(syms.join(','))}`)
      .then((r) => r.json())
      .then((j) => {
        if (!on || !j.rows) return;
        const m: Record<string, { ticker: string; referenceUsd: number | null; asOf: string | null }> = {};
        for (const row of j.rows) m[row.symbol] = { ticker: row.ticker, referenceUsd: row.referenceUsd, asOf: row.asOf };
        setStockRefs(m);
      })
      .catch(() => {});
    return () => { on = false; };
  }, [tokenTab, tokens]);

  const runBacktest = useCallback(
    async (body: Record<string, unknown>, label: string, rulesOverride?: RuleSet) => {
      const useRules = rulesOverride ?? rules;
      if (rulesOverride) setRules(rulesOverride);
      setLastUniverse((body.universe as Record<string, unknown>) ?? { kind: 'snapshot' });
      setLoading(true);
      setErr(null);
      setReportLabel(label);
      try {
        const r = await fetch(`${API}/api/backtest`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, rules: useRules }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (j.error) throw new Error(j.error);
        setReport(j);
        track('backtest_run', { universe: (body.universe as { kind?: string } | undefined)?.kind ?? 'snapshot', tp: useRules.tpPct, sl: useRules.slPct });
        setModal('result');
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'failed');
      } finally {
        setLoading(false);
      }
    },
    [rules, track]
  );

  const backtestToken = (s: Survivor) =>
    runBacktest(
      { universe: { kind: 'token-list', items: [{ mint: s.mint, pool: s.poolAddress, symbol: s.symbol }] } },
      `${s.symbol} · live`
    );

  const backtestRow = (t: TokenRow) =>
    runBacktest(
      { universe: { kind: 'token-list', items: [{ mint: t.mint, pool: t.poolAddress, symbol: t.symbol }] } },
      `${t.symbol} · live`
    );

  const backtestPassed = (p: PassedToken) =>
    runBacktest(
      { universe: { kind: 'token-list', items: [{ mint: p.mint, pool: p.poolAddress, symbol: p.symbol }] } },
      `${p.symbol} · live`,
      mergeRuleSet(SCREEN_RULES)
    );

  const runDemo = () => runBacktest({ universe: { kind: 'snapshot' }, limit: 24 }, 'Demo universe · bias-free recorded calls');

  const runSweepFn = useCallback(async () => {
    setSweepLoading(true);
    setErr(null);
    try {
      const r = await fetch(`${API}/api/sweep`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ universe: { kind: 'snapshot' }, rules, limit: 40 }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      setSweep(j);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'sweep failed');
    } finally {
      setSweepLoading(false);
    }
  }, [rules]);

  const applyCell = (c: SweepCell) => setRules((r) => ({ ...r, tpPct: c.tpPct, slPct: c.slPct }));

  useEffect(() => {
    try { const w = localStorage.getItem('wallet'); if (w) { setWallet(w); fetchBalance(w); } } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!walletMenuOpen) return;
    const h = (e: MouseEvent) => { if (walletMenuRef.current && !walletMenuRef.current.contains(e.target as Node)) setWalletMenuOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [walletMenuOpen]);

  const fetchBalance = async (addr: string) => {
    try {
      const r = await fetch(`${API}/api/wallet/balance?address=${addr}`);
      const j = await r.json();
      if (typeof j.sol === 'number') setSolBalance(j.sol);
    } catch {}
  };

  const connectWallet = async () => {
    const provider = (window as unknown as { solana?: any }).solana;
    if (!provider) {
      // Mobile browsers don't inject a wallet provider; wallets only expose one inside their own
      // in-app browser. Deeplink into Phantom's in-app browser on this URL, where connect works.
      const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isMobile) {
        const url = encodeURIComponent(window.location.href);
        const ref = encodeURIComponent(window.location.origin);
        window.location.href = `https://phantom.app/ul/browse/${url}?ref=${ref}`;
        return;
      }
      setErr('No Solana wallet detected. Install Phantom or Backpack.');
      return;
    }
    setWalletBusy(true);
    setErr(null);
    try {
      await provider.connect();
      const pubkey: string = provider.publicKey.toString();
      const message = `Sign in to Stack Alpha Backtester\nts:${Date.now()}\nnonce:${Math.random().toString(36).slice(2)}`;
      const signed = await provider.signMessage(new TextEncoder().encode(message), 'utf8');
      const signature = Array.from(signed.signature as Uint8Array);
      const r = await fetch(`${API}/api/auth/solana`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pubkey, message, signature }),
      });
      const j = await r.json();
      if (j.wallet) {
        setWallet(j.wallet);
        try { localStorage.setItem('wallet', j.wallet); } catch {}
        fetchBalance(j.wallet);
        track('wallet_connect');
      } else setErr(j.error || 'sign-in failed');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'wallet connection cancelled');
    } finally {
      setWalletBusy(false);
    }
  };

  const disconnectWallet = async () => {
    try { (window as unknown as { solana?: any }).solana?.disconnect?.(); } catch {}
    try { localStorage.removeItem('wallet'); } catch {}
    setWallet(null);
    setSolBalance(null);
    setExec(null);
  };

  const analyzeExec = async () => {
    if (!wallet) return;
    setExecLoading(true);
    setErr(null);
    try {
      const r = await fetch(`${API}/api/wallet/execution?address=${wallet}`);
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      setExec(j);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'execution analysis failed');
    } finally {
      setExecLoading(false);
    }
  };

  const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

  const shareCard = () => {
    if (!report) return;
    track('share');
    const p = new URLSearchParams({
      score: String(realityScore),
      paper: report.meanPaperPeak.toFixed(2),
      real: report.meanRealizedMultiple.toFixed(2),
      win: String(Math.round(report.winRate * 100)),
      delta: report.survivorshipDelta.toFixed(2),
      label: reportLabel,
    });
    window.open(`/api/og?${p.toString()}`, '_blank');
  };
  const saveSnapshot = async () => {
    if (!report) return;
    try {
      const r = await fetch('/api/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ report, label: reportLabel }) });
      const j = await r.json();
      if (j.id) {
        navigator.clipboard?.writeText(`${window.location.origin}/r/${j.id}`);
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
        track('save_snapshot');
      }
    } catch {}
  };
  const exportCsv = () => report && downloadFile('stack-alpha-backtest.csv', toCsv(report), 'text/csv');
  const exportJson = () => report && downloadFile('stack-alpha-backtest.json', JSON.stringify(report, null, 2), 'application/json');
  const copyLink = () => {
    const p = new URLSearchParams();
    p.set('tp', String(rules.tpPct)); p.set('sl', String(rules.slPct)); p.set('tr', String(rules.trailPct));
    p.set('hold', String(rules.maxHoldDays)); p.set('size', String(rules.tradeUsd)); p.set('fee', String(rules.swapFeeBps));
    const u = lastUniverse as { kind?: string; items?: { mint?: string; pool?: string }[] };
    if (u?.kind === 'token-list' && u.items?.[0]?.mint) {
      p.set('t', u.items[0].mint);
      if (u.items[0].pool) p.set('pool', u.items[0].pool);
    } else {
      p.set('demo', '1');
    }
    const url = `${window.location.origin}${window.location.pathname}?${p.toString()}`;
    navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (![...sp.keys()].length) return;
    const r: RuleSet = { ...DEFAULT_RULESET };
    const num = (k: string, key: keyof RuleSet) => {
      const v = sp.get(k);
      if (v != null && Number.isFinite(Number(v))) (r as unknown as Record<string, number>)[key] = Number(v);
    };
    num('tp', 'tpPct'); num('sl', 'slPct'); num('tr', 'trailPct');
    num('hold', 'maxHoldDays'); num('size', 'tradeUsd'); num('fee', 'swapFeeBps');
    const t = sp.get('t');
    if (t) {
      runBacktest({ universe: { kind: 'token-list', items: [{ mint: t, pool: sp.get('pool') || undefined }] } }, `${t.slice(0, 6)}… · shared`, r);
    } else if (sp.get('demo')) {
      runBacktest({ universe: { kind: 'snapshot' }, limit: 40 }, 'Demo universe · shared', r);
    } else {
      setRules(r);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const realityScore = report && report.meanPaperPeak > 0
    ? Math.max(0, Math.min(100, Math.round((report.meanRealizedMultiple / report.meanPaperPeak) * 100)))
    : 0;

  const strategySummary = `TP ${rules.tpPct}% · SL ${rules.slPct}% · ${rules.maxHoldDays}d · $${rules.tradeUsd}`;

  const lu = lastUniverse as { kind?: string; items?: { mint?: string }[] };
  const buyTarget = report && lu?.kind === 'token-list' && lu.items?.[0]?.mint
    ? { mint: lu.items[0].mint as string, symbol: report.trades?.[0]?.symbol || reportLabel.split(' ')[0] || 'token' }
    : null;

  return (
    <div className={`root ${mode}`}>
      <style>{CSS}</style>
      <div className="bg-orbs" aria-hidden />

      <header className="topbar">
        <div className="brand">
          <div className="logo">◇</div>
          <div className="brand-name">Stack Alpha</div>
          <span className="brand-tag">Honest Solana backtesting</span>
        </div>
        <div className="topbar-right">
          {view === 'backtest' && (
            <button
              className="strat-chip"
              onClick={() => document.getElementById('strategy')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              title="Edit your strategy"
            >
              <span className="sc-dot" /> {strategySummary}
            </button>
          )}
          {wallet ? (
            <div className="wallet-wrap" ref={walletMenuRef}>
              <button className="wallet on" onClick={() => setWalletMenuOpen((o) => !o)} title="Wallet menu" aria-haspopup="menu" aria-expanded={walletMenuOpen}>
                <i /> {solBalance != null ? `${solBalance.toFixed(solBalance >= 1 ? 2 : 3)} SOL` : shortAddr(wallet)} <span className="caret">▾</span>
              </button>
              {walletMenuOpen && (
                <div className="wallet-menu" role="menu">
                  <div className="wm-head">
                    <span className="wm-addr">{shortAddr(wallet)}</span>
                    <span className="wm-bal">{solBalance != null ? `${solBalance.toFixed(4)} SOL` : '…'}</span>
                  </div>
                  <button role="menuitem" onClick={() => { navigator.clipboard?.writeText(wallet); setWalletCopied(true); setTimeout(() => setWalletCopied(false), 1200); }}>{walletCopied ? 'Copied ✓' : 'Copy address'}</button>
                  <button role="menuitem" onClick={() => { setWalletMenuOpen(false); setModal('receive'); }}>Receive tokens</button>
                  <a role="menuitem" href={`https://solscan.io/account/${wallet}`} target="_blank" rel="noreferrer" onClick={() => setWalletMenuOpen(false)}>View on Solscan ↗</a>
                  <button role="menuitem" className="danger" onClick={() => { setWalletMenuOpen(false); disconnectWallet(); }}>Disconnect</button>
                </div>
              )}
            </div>
          ) : (
            <button className="wallet" onClick={connectWallet} disabled={walletBusy}>{walletBusy ? 'Connecting…' : 'Connect wallet'}</button>
          )}
          <div className="seg" role="tablist" aria-label="Display mode">
            <button className={mode === 'play' ? 'on' : ''} onClick={() => setModeP('play')}>Play</button>
            <button className={mode === 'pro' ? 'on' : ''} onClick={() => setModeP('pro')}>Pro</button>
          </div>
        </div>
      </header>

      <nav className="views" aria-label="Tools">
        <button className={view === 'backtest' ? 'on' : ''} onClick={() => setView('backtest')}>Backtester</button>
        <button className={view === 'lp' ? 'on' : ''} onClick={() => setView('lp')}>LP Planner</button>
        <button className={view === 'funding' ? 'on' : ''} onClick={() => setView('funding')}>Funding</button>
      </nav>

      <main className={`workspace ${view !== 'backtest' ? 'single' : ''}`}>
        {view === 'backtest' && (
        <aside className="rail" id="strategy">
          <div className="rail-card">
            <div className="step">Step 1 · Strategy</div>
            <h2>Your exit rules</h2>
            <p className="dim sm">Applied to every backtest. Start from a preset, then fine-tune.</p>
            <div className="presets">
              {PRESETS.map((p) => {
                const on = p.r.tpPct === rules.tpPct && p.r.slPct === rules.slPct && p.r.trailPct === rules.trailPct && p.r.maxHoldDays === rules.maxHoldDays;
                return (
                  <button key={p.k} className={`preset ${on ? 'on' : ''}`} onClick={() => setRules((r) => ({ ...r, ...p.r }))} title={p.hint}>
                    {p.k}
                  </button>
                );
              })}
            </div>
            <div className="rules">
              {RULE_FIELDS.map((f) => (
                <label key={f.key} className="field">
                  <span className="field-label">{f.label}</span>
                  <span className="field-input">
                    <input type="number" value={rules[f.key]} onChange={(e) => setRules((r) => ({ ...r, [f.key]: Number(e.target.value) }))} />
                    <i>{f.hint}</i>
                  </span>
                </label>
              ))}
            </div>
            <details className="entry-filters">
              <summary>Entry filters (which candidates get traded)</summary>
              <div className="rules">
                {ENTRY_FIELDS.map((f) => (
                  <label key={f.key} className="field">
                    <span className="field-label">{f.label}</span>
                    <span className="field-input">
                      <input type="number" value={rules[f.key]} onChange={(e) => setRules((r) => ({ ...r, [f.key]: Number(e.target.value) }))} />
                      <i>{f.hint}</i>
                    </span>
                  </label>
                ))}
              </div>
            </details>
            <div className="rail-actions">
              <button className="btn ghost sm" onClick={runDemo} disabled={loading}>{loading ? 'Running…' : 'Try a demo run'}</button>
              <button className="btn ghost sm" onClick={runSweepFn} disabled={sweepLoading}>{sweepLoading ? 'Sweeping…' : 'Sweep TP × SL'}</button>
            </div>
          </div>
        </aside>
        )}

        <section className="stage">
          {view === 'backtest' && (<>
          <div className="stage-pick">
            <div className="step">Step 2 · Pick a token</div>
            <TokenSearch onPick={backtestRow} busy={loading} />
            <p className="dim sm">Search any Solana token, or browse the live feeds below. Click any to backtest it instantly against your rules.</p>
          </div>

          {err && <p className="error">Error: {err}</p>}

          {loading && (
            <div className="result-loading"><span className="spinner" /> Replaying real pool history with honest fees &amp; slippage…</div>
          )}

          {report && modal === 'none' && !loading && (
            <button className="result-bar" onClick={() => setModal('result')}>
              <span className="rb-left"><span className="step accent">Result</span> <b>{reportLabel}</b></span>
              <span className="rb-right">Reality {realityScore}/100 · realized {fmtX(report.meanRealizedMultiple)} · open →</span>
            </button>
          )}

          {modal === 'result' && report && (
            <div className="modal-bg" onClick={() => setModal('none')}>
              <div className="modal result-modal" onClick={(e) => e.stopPropagation()}>
                <button className="modal-close" onClick={() => setModal('none')}>✕</button>
                <div className="panel-head">
                <div>
                  <div className="step accent">Step 3 · Result</div>
                  <h2>{reportLabel}</h2>
                  <p className="dim sm">TP {report.ruleSet.tpPct}% · SL {report.ruleSet.slPct}% · trail {report.ruleSet.trailPct}% · {report.ruleSet.maxHoldDays}d hold · ${report.ruleSet.tradeUsd}/trade</p>
                </div>
                <div className="actions">
                  {buyTarget && <button className="btn primary sm" onClick={() => setModal('buy')}>Buy {buyTarget.symbol}</button>}
                  <button className="btn ghost sm" onClick={shareCard}>Share card</button>
                  <button className="btn ghost sm" onClick={saveSnapshot}>{saved ? 'Saved ✓' : 'Save snapshot'}</button>
                  <button className="btn ghost sm" onClick={copyLink}>{copied ? 'Copied ✓' : 'Copy link'}</button>
                  <button className="btn ghost sm" onClick={exportCsv}>CSV</button>
                  <button className="btn ghost sm" onClick={exportJson}>JSON</button>
                </div>
              </div>

              {mode === 'play' && (
                <RealityCheck paper={report.meanPaperPeak} real={report.meanRealizedMultiple} delta={report.survivorshipDelta} unsellable={report.unsellableWinners} runId={report.generatedAt} />
              )}
              <RealityScore score={realityScore} paper={report.meanPaperPeak} real={report.meanRealizedMultiple} delta={report.survivorshipDelta} />

              <div className="tiles">
                <Tile label="Win rate" value={fmtPct(report.winRate)} sub={`${report.resolved} resolved`} />
                <Tile label="Mean realized" value={fmtX(report.meanRealized)} sub={`median ${fmtX(report.medianRealized)}`} tone={report.meanRealized >= 1 ? 'good' : 'bad'} />
                <Tile label="Total PnL" value={fmtUsd(report.totalPnlUsd)} sub={`$${rules.tradeUsd}/trade`} tone={report.totalPnlUsd >= 0 ? 'good' : 'bad'} />
                <Tile label="Max drawdown" value={`${report.maxDrawdownPct.toFixed(0)}%`} sub="peak-to-trough" />
                <Tile label="Unsellable winners" value={String(report.unsellableWinners)} sub="2× on paper, couldn't exit" tone={report.unsellableWinners > 0 ? 'bad' : undefined} />
              </div>

              {report.entryFunnel && report.entryFunnel.some((f) => f.dropped > 0) && (
                <div className="card">
                  <div className="card-title">Entry funnel</div>
                  <p className="dim">
                    {report.consideredCalls.toLocaleString()} candidates → {report.passedFilters.toLocaleString()} passed your entry rules → {report.ran.toLocaleString()} simulated.
                  </p>
                  <div className="funnel">
                    {report.entryFunnel.filter((f) => f.dropped > 0).map((f) => (
                      <div key={f.filter} className="funnel-row"><span>{f.filter}</span><b className="bad">−{f.dropped}</b></div>
                    ))}
                  </div>
                </div>
              )}

              {report.percentiles && (
                <div className="card">
                  <div className="card-title">Realized distribution</div>
                  <div className="dist">
                    {([['p10', report.percentiles.p10], ['p25', report.percentiles.p25], ['median', report.percentiles.p50], ['p75', report.percentiles.p75], ['p90', report.percentiles.p90]] as [string, number][]).map(([k, v]) => (
                      <div key={k} className="dist-item">
                        <span className="dist-k">{k}</span>
                        <span className={`dist-v ${v >= 1 ? 'good' : 'bad'}`}>{fmtX(v)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {mode === 'play' && report.trades.some((t) => t.candles > 0) && (
                <div className="card chart-card">
                  <div className="card-title">Paper peak vs. realized</div>
                  <p className="dim">Each dot is one trade. Below the diagonal is value the chart showed but you couldn&apos;t bank.</p>
                  <Scatter trades={report.trades.filter((t) => t.candles > 0)} />
                  <Legend />
                </div>
              )}

              <div className="card">
                <div className="card-title">Trades · {report.resolved} resolved · {report.skippedNoData} no data</div>
                <p className="dim">Entry at first candle; intrabar ties resolve stop-first; exit depth capped by real traded volume; unsellable ⇒ ~0 recovered. Click a row to replay the trade.</p>
                <TradeTable trades={report.trades} onSelect={(t) => { setDrill(t); setModal('drill'); }} />
              </div>

              <p className="foot">
                {report.universe.calls} calls from {report.universe.totalCandidatesLogged.toLocaleString()} candidates ·{' '}
                {report.dataSource} · {new Date(report.generatedAt).toLocaleString()}
              </p>
              </div>
            </div>
          )}

          {!loading && !report && (
            <div className="intro">
              <span className="live-badge"><i /> Live Coingecko data</span>
              <h1>See what you&apos;d <em>actually</em> have banked.</h1>
              <p>
                Most Solana backtests lie: the losers quietly vanish. This one replays real pool history,
                including tokens that have since died, and charges honest fees, slippage, and a sellability
                haircut. Pick any token above to run your first honest backtest.
              </p>
            </div>
          )}

          <section className="panel tokens">
            <div className="panel-head">
              <div>
                <h2>Browse tokens {tokenTab !== 'survivors' && tokenLive && <span className="live-dot"><i /> live</span>}</h2>
                <p className="dim sm">
                  {tokenTab === 'passed'
                    ? 'Tokens a moderate strategy would have profited on, surfaced by honest backtest — not a generic list.'
                    : tokenTab === 'survivors'
                    ? 'Live memecoins that actually survived (1,000+ 24h traders, not a rug). Pick any to backtest.'
                    : tokenTab === 'stocks'
                    ? 'Tokenized stocks (xStocks) on Solana. Backtest equities like any token.'
                    : 'Real-time Solana tokens from Coingecko (streaming). Click any row to backtest.'}
                </p>
              </div>
              <div className="pills token-tabs">
                {TOKEN_TABS.map((t) => (
                  <button key={t.k} className={`pill ${tokenTab === t.k ? 'on' : ''}`} onClick={() => setTokenTab(t.k)}>{t.label}</button>
                ))}
              </div>
            </div>

            {tokenTab === 'passed' ? (
              <>
                <p className="dim scan-line">Backtested with the <b>Balanced</b> strategy (TP 100% / SL 25% / 14d) over the last 14 days on real pool history — dead pools, fees and slippage included. This is what <b>would</b> have happened, not a prediction.{passed ? ` ${passed.passed.length} of ${passed.scanned} passed.` : ''}</p>
                {passedLoading && !passed && <div className="result-loading"><span className="spinner" /> Backtesting live tokens with the Balanced strategy…</div>}
                {passed && passed.passed.length === 0 && <div className="empty">Nothing cleared the Balanced backtest right now. Most tokens lose after real costs — that scarcity is the honest signal. Check back soon.</div>}
                {passed && passed.passed.length > 0 && (
                  <div className="cards">
                    {passed.passed.map((p) => (
                      <button key={p.mint} className="card passed-card" onClick={() => backtestPassed(p)} disabled={loading}>
                        <div className="pc-top"><span className="pc-sym">{p.symbol}</span><span className="pc-mult good">{p.realizedMultiple.toFixed(2)}×</span></div>
                        <div className="pc-sub">realized over 14d · paper {p.paperPeakMultiple.toFixed(2)}× · {p.exitReason.replace('_', ' ')}</div>
                        <div className="pc-cta">Backtest in full →</div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : tokenTab === 'survivors' ? (
              <>
                <div className="pills ages">
                  {AGES.map((a) => (
                    <button key={a} className={`pill ${a === maxAge ? 'on' : ''}`} onClick={() => setMaxAge(a)}>{a}</button>
                  ))}
                </div>
                {discoLoading && <div className="skeleton-row">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div>}
                {discoErr && <p className="error">Discovery error: {discoErr}</p>}
                {disco && !discoLoading && (
                  <>
                    <p className="dim scan-line">
                      Scanned <b>{disco.scanned}</b> live pools · <b>{disco.qualified}</b> qualified · top {disco.top.length}
                    </p>
                    {disco.top.length === 0 ? (
                      <div className="empty">
                        Nothing cleared every check for this window right now. That scarcity is the honest signal. Try a longer max age.
                      </div>
                    ) : (
                      <div className="cards">
                        {disco.top.map((s) => (
                          <SurvivorCard key={s.poolAddress} s={s} onBacktest={() => backtestToken(s)} busy={loading} />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <TokenExplorer tokens={tokens} loading={tokensLoading} onBacktest={backtestRow} busy={loading} premiums={tokenTab === 'stocks' ? stockRefs : undefined} />
            )}
          </section>

          {wallet && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Your execution quality</h2>
                  <p className="dim sm">Your recent swaps vs the market price at each fill: the hidden cost of slippage, the same honesty lens on your own trades.</p>
                </div>
                <button className="btn ghost sm" onClick={analyzeExec} disabled={execLoading}>{execLoading ? 'Analyzing…' : 'Analyze my swaps'}</button>
              </div>
              {exec && <ExecPanel exec={exec} />}
            </section>
          )}

          {sweep && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Robustness sweep</h2>
                  <p className="dim sm">Median realized across take-profit × stop-loss on the demo universe. A good strategy shows a broad green region, not one lucky cell. Click any cell to apply it.</p>
                </div>
              </div>
              <SweepHeatmap sweep={sweep} onPick={applyCell} />
            </section>
          )}
          </>)}

          {view === 'lp' && <LpPlanner />}
          {view === 'funding' && <FundingMonitor />}

          <footer className="page-foot">
            Market data by <a href="https://www.coingecko.com" target="_blank" rel="noreferrer">Coingecko</a>.
            Not financial advice. Results show methodology, not a recommendation.
          </footer>
        </section>
      </main>

      {modal === 'drill' && drill && report && <TradeDrill trade={drill} ruleSet={report.ruleSet} onClose={() => { setDrill(null); setModal('result'); }} />}
      {modal === 'buy' && buyTarget && <BuyModal mint={buyTarget.mint} symbol={buyTarget.symbol} wallet={wallet} solBalance={solBalance} onConnect={connectWallet} walletBusy={walletBusy} onClose={() => setModal('result')} />}
      {modal === 'receive' && wallet && <ReceiveModal address={wallet} onClose={() => setModal('none')} />}
      {consent === null && <ConsentBanner onAccept={acceptConsent} onDecline={declineConsent} />}
    </div>
  );
}

function ReceiveModal({ address, onClose }: { address: string; onClose: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let on = true;
    import('qrcode')
      .then((mod) => ((mod as unknown as { default?: typeof import('qrcode') }).default ?? mod).toDataURL(address, { width: 224, margin: 1, color: { dark: '#0a0b0a', light: '#ffffff' } }))
      .then((d) => { if (on) setQr(d); })
      .catch(() => {});
    return () => { on = false; };
  }, [address]);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal receive" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>✕</button>
        <div className="card-title">Receive tokens</div>
        <p className="dim sm">Send SOL or any SPL token to this Solana address.</p>
        <div className="receive-qr-wrap">{qr ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="receive-qr" src={qr} alt="Wallet address QR code" width={224} height={224} />
        ) : <div className="receive-qr placeholder" />}</div>
        <div className="receive-addr">{address}</div>
        <button className="btn primary buy-connect" onClick={() => { navigator.clipboard?.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied ✓' : 'Copy address'}</button>
      </div>
    </div>
  );
}

function BuyModal({ mint, symbol, wallet, solBalance, onConnect, walletBusy, onClose }: { mint: string; symbol: string; wallet: string | null; solBalance: number | null; onConnect: () => void; walletBusy: boolean; onClose: () => void }) {
  const [amount, setAmount] = useState('0.1');
  const [slip, setSlip] = useState(100);
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [state, setState] = useState<'idle' | 'quoting' | 'quoted' | 'signing' | 'confirming' | 'done' | 'error'>('idle');
  const [sig, setSig] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const amt = Number(amount);
  const needed = amt + 0.01;
  const insufficient = solBalance != null && amt > 0 && solBalance < needed;

  const getQuote = async () => {
    if (!wallet) return;
    const amt = Number(amount);
    if (!(amt > 0)) { setErr('Enter a SOL amount'); setState('error'); return; }
    setState('quoting'); setErr(null); setQuote(null);
    try {
      const r = await fetch(`${API}/api/swap`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ outputMint: mint, amountSol: amt, userPublicKey: wallet, slippageBps: slip }) });
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      setQuote(j); setState('quoted');
    } catch (e) { setErr(e instanceof Error ? e.message : 'quote failed'); setState('error'); }
  };

  const confirm = async () => {
    if (!quote || !wallet) return;
    setErr(null);
    try {
      // Re-fetch a fresh swap tx so its blockhash is current when signed (a stale one silently drops).
      setState('signing');
      const sr = await fetch(`${API}/api/swap`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ outputMint: mint, amountSol: amt, userPublicKey: wallet, slippageBps: slip }) });
      const fresh = await sr.json();
      if (fresh.error) throw new Error(fresh.error);
      const provider = (window as unknown as { solana?: { signAndSendTransaction: (tx: unknown) => Promise<{ signature?: string } | string> } }).solana;
      if (!provider) throw new Error('No Solana wallet detected');
      const buf = Uint8Array.from(atob(fresh.swapTransaction), (c) => c.charCodeAt(0));
      const { VersionedTransaction } = await import('@solana/web3.js');
      const tx = VersionedTransaction.deserialize(buf);
      const res = await provider.signAndSendTransaction(tx);
      const signature = String((res && typeof res === 'object' && 'signature' in res ? res.signature : res) ?? '');
      if (!signature) throw new Error('wallet did not return a transaction signature');
      setSig(signature);
      // Don't claim success until the chain confirms it actually landed.
      setState('confirming');
      const c = await fetch(`${API}/api/wallet/confirm?sig=${signature}`).then((r) => r.json());
      if (c.success) setState('done');
      else throw new Error(c.err ? `Swap failed onchain: ${c.err}` : 'The swap did not confirm — it likely ran out of SOL or expired. Nothing was charged; fund your wallet and try again.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'transaction cancelled');
      setState('error');
    }
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal buy" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>✕</button>
        <div className="card-title">Buy {symbol}</div>
        <p className="dim sm">Swap SOL for {symbol} on Solana via Jupiter. You sign in your own wallet and the swap settles onchain. Not financial advice.</p>
        {!wallet ? (
          <button className="btn primary buy-connect" onClick={onConnect} disabled={walletBusy}>{walletBusy ? 'Connecting…' : 'Connect wallet to buy'}</button>
        ) : state === 'done' ? (
          <div className="buy-done">
            <div className="buy-check">✓</div>
            <p>Swap confirmed onchain — you now hold {symbol}.</p>
            <a className="btn primary sm" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">View transaction ↗</a>
          </div>
        ) : (
          <>
            <div className="buy-fields">
              <label className="field"><span className="field-label">You pay</span><span className="field-input"><input type="number" value={amount} step="0.05" min="0" onChange={(e) => setAmount(e.target.value)} /><i>SOL</i></span></label>
              <label className="field"><span className="field-label">Max slippage</span><span className="field-input"><input type="number" value={slip / 100} step="0.5" min="0.1" onChange={(e) => setSlip(Math.max(10, Math.round((Number(e.target.value) || 1) * 100)))} /><i>%</i></span></label>
            </div>
            {quote && (
              <div className="card buy-quote">
                <div className="bq-row"><span>You receive</span><b>~{quote.outAmount.toLocaleString(undefined, { maximumFractionDigits: 4 })} {symbol}</b></div>
                <div className="bq-row"><span>Minimum received</span><b>{quote.minOutAmount.toLocaleString(undefined, { maximumFractionDigits: 4 })} {symbol}</b></div>
                <div className="bq-row"><span>Price impact</span><b className={quote.priceImpactPct * 100 >= 1 ? 'bad' : 'good'}>{(quote.priceImpactPct * 100).toFixed(2)}%</b></div>
                {quote.routeLabels.length > 0 && <div className="bq-row"><span>Route</span><b>{quote.routeLabels.join(' → ')}</b></div>}
              </div>
            )}
            {solBalance != null && <p className="dim sm buy-bal">Wallet balance: {solBalance.toFixed(4)} SOL</p>}
            {insufficient && <p className="error">Not enough SOL — you have {solBalance!.toFixed(4)}, need about {needed.toFixed(3)} (amount + network fees). Fund your wallet, then buy.</p>}
            {err && <p className="error">{err}</p>}
            <div className="buy-actions">
              {!quote ? (
                <button className="btn primary" onClick={getQuote} disabled={state === 'quoting'}>{state === 'quoting' ? 'Getting quote…' : 'Get quote'}</button>
              ) : (
                <>
                  <button className="btn ghost sm" onClick={getQuote} disabled={state === 'signing' || state === 'confirming' || state === 'quoting'}>Refresh</button>
                  <button className="btn primary" onClick={confirm} disabled={state === 'signing' || state === 'confirming' || insufficient}>{state === 'signing' ? 'Confirm in wallet…' : state === 'confirming' ? 'Confirming onchain…' : `Buy ${symbol}`}</button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ConsentBanner({ onAccept, onDecline }: { onAccept: () => void; onDecline: () => void }) {
  return (
    <div className="consent">
      <div className="consent-text">
        We record anonymous usage to improve the product: a session tied to your <b>IP address</b> and,
        only if you allow the browser prompt, your <b>precise location</b>. Stored encrypted; never sold.
      </div>
      <div className="consent-actions">
        <button className="btn ghost sm" onClick={onDecline}>Decline</button>
        <button className="btn primary sm" onClick={onAccept}>Accept</button>
      </div>
    </div>
  );
}

function TradeDrill({ trade, ruleSet, onClose }: { trade: TradeResult; ruleSet: RuleSet; onClose: () => void }) {
  const [path, setPath] = useState<{ ts: number; h: number; l: number; c: number }[] | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let on = true;
    setState('loading');
    fetch(`${API}/api/trade-path?pool=${trade.poolAddress}&entryTs=${trade.entryTs}&days=${ruleSet.maxHoldDays}`)
      .then((r) => r.json())
      .then((j) => {
        if (!on) return;
        if (j.error || !j.path?.length) setState('error');
        else { setPath(j.path); setState('ready'); }
      })
      .catch(() => on && setState('error'));
    return () => { on = false; };
  }, [trade, ruleSet]);

  const tp = trade.entryPrice * (1 + ruleSet.tpPct / 100);
  const sl = trade.entryPrice * (1 - ruleSet.slPct / 100);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>✕</button>
        <div className="card-title">{trade.symbol || trade.tokenAddress.slice(0, 6)} · trade replay</div>
        <p className="dim">
          Entry {fmtX(1)} → exit {fmtX(trade.realizedMultiple)} ({trade.exitReason.replace('_', ' ')}
          {!trade.sellable ? ', unsellable' : ''}) · paper peak {fmtX(trade.paperPeakMultiple)}
        </p>
        {state === 'loading' && <p className="muted">Loading price path…</p>}
        {state === 'error' && <p className="muted">No price path available for this trade.</p>}
        {state === 'ready' && path && <TradePathChart path={path} entry={trade.entryPrice} tp={tp} sl={sl} exitTs={trade.exitTs} exitPrice={trade.exitPrice} />}
      </div>
    </div>
  );
}

function TradePathChart({ path, entry, tp, sl, exitTs, exitPrice }: { path: { ts: number; h: number; l: number; c: number }[]; entry: number; tp: number; sl: number; exitTs: number | null; exitPrice: number | null }) {
  const W = 660, H = 320, pad = 46;
  const hi = Math.max(tp, ...path.map((p) => p.h));
  const lo = Math.min(sl, ...path.map((p) => p.l));
  const span = hi - lo || 1;
  const x = (i: number) => pad + (i / Math.max(1, path.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - lo) / span) * (H - pad * 2);
  const line = path.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join(' ');
  const exitIdx = exitTs ? path.findIndex((p) => p.ts >= exitTs) : -1;
  const lvl = (v: number, label: string, color: string, dash: string) => (
    <g>
      <line x1={pad} y1={y(v)} x2={W - pad} y2={y(v)} stroke={color} strokeDasharray={dash} opacity={0.8} />
      <text x={W - pad} y={y(v) - 4} className="tk" textAnchor="end" fill={color}>{label}</text>
    </g>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="scatter" role="img" aria-label="Trade price path">
      {lvl(entry, 'entry', 'var(--text-faint)', '')}
      {lvl(tp, 'take-profit', 'var(--good)', '5 4')}
      {lvl(sl, 'stop', 'var(--stop)', '5 4')}
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth={1.8} />
      {exitIdx >= 0 && exitPrice != null && (
        <circle cx={x(exitIdx)} cy={y(exitPrice)} r={5.5} fill="var(--bad)" stroke="var(--bg-elev)" strokeWidth={1.5}>
          <title>exit</title>
        </circle>
      )}
    </svg>
  );
}

function RealityCheck({ paper, real, delta, unsellable, runId }: { paper: number; real: number; delta: number; unsellable: number; runId: string }) {
  const [val, setVal] = useState(real);
  const [collapsed, setCollapsed] = useState(true);

  useEffect(() => {
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !(paper > 1)) {
      setVal(real);
      setCollapsed(true);
      return;
    }
    let raf = 0;
    let start = 0;
    setCollapsed(false);
    setVal(1);
    const UP = 900, HOLD = 550, DOWN = 800;
    const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
    const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const tick = (t: number) => {
      if (!start) start = t;
      const e = t - start;
      if (e < UP) {
        setVal(1 + (paper - 1) * easeOut(e / UP));
        raf = requestAnimationFrame(tick);
      } else if (e < UP + HOLD) {
        setVal(paper);
        raf = requestAnimationFrame(tick);
      } else if (e < UP + HOLD + DOWN) {
        setCollapsed(true);
        setVal(paper + (real - paper) * easeInOut((e - UP - HOLD) / DOWN));
        raf = requestAnimationFrame(tick);
      } else {
        setVal(real);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const tone = collapsed ? (real >= 1 ? 'good' : 'bad') : 'good';
  return (
    <div className="reality-check">
      <div className="rc-label">{collapsed ? 'What you could actually bank' : 'What the chart showed'}</div>
      <div className={`rc-num tone-${tone}`}>{val.toFixed(2)}×</div>
      <div className={`rc-reveal ${collapsed ? 'show' : ''}`}>
        <span className="rc-chip tone-bad">▼ {Math.abs(delta).toFixed(2)}× survivorship gap</span>
        {unsellable > 0 && (
          <span className="rc-chip tone-bad">{unsellable} unsellable “winner{unsellable > 1 ? 's' : ''}”</span>
        )}
      </div>
    </div>
  );
}

function RealityScore({ score, paper, real, delta }: { score: number; paper: number; real: number; delta: number }) {
  const tone = score >= 66 ? 'good' : score >= 33 ? 'warn' : 'bad';
  return (
    <div className="card reality">
      <div className="reality-score">
        <div className={`score-num tone-${tone}`}>{score}<span>/100</span></div>
        <div className="score-label">Reality Score</div>
        <div className="score-sub">share of the paper peak you could actually bank</div>
      </div>
      <div className="reality-bars">
        <div className="rb">
          <span className="rb-k">On paper</span>
          <span className="rb-v">{fmtX(paper)}</span>
        </div>
        <div className="reality-track">
          <div className={`reality-fill tone-${tone}`} style={{ width: `${score}%` }} />
        </div>
        <div className="rb">
          <span className="rb-k">Actually banked</span>
          <span className="rb-v">{fmtX(real)}</span>
        </div>
        <div className="reality-delta">
          Survivorship gap <b className="tone-bad">{delta >= 0 ? '−' : '+'}{Math.abs(delta).toFixed(2)}×</b>
          <span className="dim"> (the difference the chart never shows you)</span>
        </div>
      </div>
    </div>
  );
}

function SurvivorCard({ s, onBacktest, busy }: { s: Survivor; onBacktest: () => void; busy: boolean }) {
  const up = s.priceChange24hPct >= 0;
  const passed = s.checks.filter((c) => c.pass).length;
  return (
    <div className="card survivor">
      <div className="sv-top">
        <div className="sv-id">
          <span className="sv-sym">{s.symbol}</span>
          <span className="sv-name">{s.name}</span>
        </div>
        <span className={`sv-chg ${up ? 'good' : 'bad'}`}>{up ? '+' : ''}{s.priceChange24hPct.toFixed(1)}%</span>
      </div>
      <div className="sv-stats">
        <span>{s.ageDays != null ? `${s.ageDays.toFixed(1)}d` : '-'}</span>
        <span>{s.uniqueTraders24h.toLocaleString()} traders</span>
        <span>{compact(s.liquidityUsd)}</span>
        {s.gtScore != null && <span>GT {s.gtScore.toFixed(0)}</span>}
      </div>
      <div className="sv-checks">
        <div className="sv-checks-head">{passed}/{s.checks.length} checks passed</div>
        <ul>
          {s.checks.map((c) => (
            <li key={c.label} className={c.pass ? 'ok' : 'bad'}>
              <span className="mk">{c.pass ? '✓' : '✗'}</span>
              <span className="lb">{c.label}</span>
              <span className="dt">{c.detail}</span>
            </li>
          ))}
        </ul>
      </div>
      <button className="btn primary sv-run" onClick={onBacktest} disabled={busy}>Backtest this →</button>
    </div>
  );
}

function ExecPanel({ exec }: { exec: ExecReport }) {
  const dragPct = exec.totalVolumeUsd > 0 ? (exec.totalHiddenCostUsd / exec.totalVolumeUsd) * 100 : 0;
  return (
    <>
      <div className="tiles">
        <Tile label="Hidden slippage cost" value={fmtUsd(exec.totalHiddenCostUsd)} sub={`across ${exec.priced} swaps`} tone="bad" />
        <Tile label="Avg slippage" value={`${exec.avgSlippageBps.toFixed(0)} bps`} sub="per fill vs market" />
        <Tile label="Volume analyzed" value={compact(exec.totalVolumeUsd)} sub={`${exec.analyzed} recent swaps`} />
        <Tile label="Hidden drag" value={`${dragPct.toFixed(2)}%`} sub="cost ÷ volume" tone="bad" />
      </div>
      <div className="card">
        <div className="card-title">Worst fills</div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Side</th><th>Token</th><th>DEX</th><th className="num">Fill</th><th className="num">Market</th><th className="num">Slip</th><th className="num">Cost</th></tr>
            </thead>
            <tbody>
              {exec.trades.slice(0, 12).map((t, i) => (
                <tr key={i}>
                  <td><span className="chip" style={{ color: t.kind === 'buy' ? 'var(--good)' : 'var(--stop)' }}>{t.kind}</span></td>
                  <td>{t.tokenAddress.slice(0, 6)}</td>
                  <td>{t.dex}</td>
                  <td className="num">${t.fillPriceUsd.toPrecision(3)}</td>
                  <td className="num">${t.marketPriceUsd.toPrecision(3)}</td>
                  <td className="num" style={{ color: t.slippageBps > 0 ? 'var(--bad)' : 'var(--good)' }}>{t.slippageBps.toFixed(0)}bps</td>
                  <td className="num" style={{ color: 'var(--bad)' }}>{fmtUsd(t.hiddenCostUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="foot">{exec.dataSource} · wallet {exec.wallet.slice(0, 4)}…{exec.wallet.slice(-4)}.</p>
    </>
  );
}

function TokenSearch({ onPick, busy }: { onPick: (t: TokenRow) => void; busy: boolean }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<TokenRow[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 1) { setResults([]); setOpen(false); return; }
    setLoading(true);
    setOpen(true);
    const id = setTimeout(async () => {
      try {
        const r = await fetch(`${API}/api/tokens/search?q=${encodeURIComponent(t)}`);
        const j = await r.json();
        setResults(j.tokens ?? []);
      } catch {} finally { setLoading(false); }
    }, 140);
    return () => clearTimeout(id);
  }, [q]);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const pick = (t: TokenRow) => { setOpen(false); setQ(''); setResults([]); onPick(t); };

  return (
    <div className="search" ref={boxRef}>
      <input
        placeholder="Search any Solana token (name or symbol)…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => q.trim().length >= 1 && setOpen(true)}
      />
      {open && q.trim().length >= 1 && (
        <div className="search-pop">
          {loading && <div className="search-empty">Searching…</div>}
          {!loading && results.length === 0 && <div className="search-empty">No tokens found.</div>}
          {results.map((t) => (
            <button key={t.poolAddress} className="search-row" disabled={busy} onClick={() => pick(t)}>
              {t.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.imageUrl} alt="" width={22} height={22} />
              ) : (
                <span className="coin-ph">{(t.symbol || '?').slice(0, 1)}</span>
              )}
              <span className="search-sym">{t.symbol}</span>
              <span className="search-name">{t.name}</span>
              <span className="search-price">{fmtPrice(t.priceUsd)}</span>
              <span className={`search-chg ${t.priceChange24hPct >= 0 ? 'good' : 'bad'}`}>{t.priceChange24hPct >= 0 ? '+' : ''}{t.priceChange24hPct.toFixed(1)}%</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TokenExplorer({ tokens, loading, onBacktest, busy, premiums }: { tokens: TokenRow[]; loading: boolean; onBacktest: (t: TokenRow) => void; busy: boolean; premiums?: Record<string, { ticker: string; referenceUsd: number | null }> }) {
  if (loading && tokens.length === 0) return <div className="card"><p className="muted">Loading live tokens…</p></div>;
  if (!tokens.length) return <div className="card"><p className="muted">No tokens right now. Try another feed.</p></div>;
  return (
    <div className="card tex">
      <div className="tex-wrap">
        <table className="tex-table">
          <thead>
            <tr>
              <th className="n">#</th><th>Coin</th><th className="n">Price</th><th>Chain</th>
              <th className="n">1h</th><th className="n">24h</th><th className="n">24h Vol</th><th className="n">FDV</th><th className="n">Age</th>{premiums && <th className="n">Premium</th>}<th></th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((t, i) => {
              const ref = premiums?.[t.symbol]?.referenceUsd ?? null;
              const prem = ref && t.priceUsd > 0 ? ((t.priceUsd - ref) / ref) * 100 : null;
              const wide = prem != null && Math.abs(prem) >= PREMIUM_ALERT_PCT;
              return (
              <tr key={t.poolAddress} className="clickable" onClick={() => !busy && onBacktest(t)} title={`Backtest ${t.symbol || t.name}`}>
                <td className="n dim">{i + 1}</td>
                <td>
                  <div className="coin">
                    {t.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={t.imageUrl} alt="" width={22} height={22} loading="lazy" />
                    ) : (
                      <span className="coin-ph">{(t.symbol || '?').slice(0, 1)}</span>
                    )}
                    <span className="coin-sym">{t.symbol || t.name}</span>
                    <span className="coin-name">{t.name}</span>
                  </div>
                </td>
                <td className="n">{fmtPrice(t.priceUsd)}</td>
                <td><span className="chip chain">Solana</span></td>
                <td className={`n ${t.priceChange1hPct >= 0 ? 'good' : 'bad'}`}>{t.priceChange1hPct >= 0 ? '▲' : '▼'} {Math.abs(t.priceChange1hPct).toFixed(1)}%</td>
                <td className={`n ${t.priceChange24hPct >= 0 ? 'good' : 'bad'}`}>{t.priceChange24hPct >= 0 ? '▲' : '▼'} {Math.abs(t.priceChange24hPct).toFixed(1)}%</td>
                <td className="n">{compact(t.volume24hUsd)}</td>
                <td className="n">{compact(t.fdvUsd)}</td>
                <td className="n dim">{fmtAge(t.ageDays)}</td>
                {premiums && (prem == null
                  ? <td className="n dim" title="no reference price">-</td>
                  : <td className={`n ${prem >= 0 ? 'good' : 'bad'}${wide ? ' alert' : ''}`} title={`${premiums[t.symbol]?.ticker} ref $${ref!.toFixed(2)}`}>{prem >= 0 ? '+' : ''}{prem.toFixed(2)}%{wide ? ' ⚠' : ''}</td>
                )}
                <td className="go">Backtest ›</td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LpPlanner() {
  const [picked, setPicked] = useState<TokenRow | null>(null);
  const [days, setDays] = useState(30);
  const [pools, setPools] = useState<LpPoolPlan[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = useCallback(async (mint: string, d: number) => {
    setLoading(true);
    setErr(null);
    setPools(null);
    try {
      const r = await fetch(`${API}/api/lp?mint=${mint}&days=${d}`);
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      setPools(j.pools ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'failed');
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>LP position planner</h2>
          <p className="dim sm">Pick a token: estimate fee income vs impermanent loss across its Raydium / Orca / Meteora pools, from real volume and price history.</p>
        </div>
      </div>
      <div className="tool-controls">
        <div className="tool-search"><TokenSearch onPick={(t) => { setPicked(t); run(t.mint, days); }} busy={loading} /></div>
        <label className="field inline">
          <span className="field-label">Window</span>
          <span className="field-input"><input type="number" value={days} onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 30))} /><i>days</i></span>
        </label>
        {picked && <button className="btn ghost sm" onClick={() => run(picked.mint, days)} disabled={loading}>{loading ? 'Estimating…' : 'Recompute'}</button>}
      </div>
      {err && <p className="error">Error: {err}</p>}
      {loading && <div className="result-loading"><span className="spinner" /> Estimating fees vs impermanent loss…</div>}
      {picked && <p className="dim sm" style={{ marginBottom: 12 }}>Comparing pools for <b>{picked.symbol}</b> over {days} days.</p>}
      {pools && !loading && (
        pools.length === 0 ? (
          <p className="muted">No pools found for this token.</p>
        ) : (
          <div className="card tex">
            <div className="tex-wrap">
              <table className="tex-table">
                <thead>
                  <tr><th>DEX</th><th className="n">Liquidity</th><th className="n">24h Vol</th><th className="n">Fee tier</th><th className="n">Fee APR</th><th className="n">Δ price ({days}d)</th><th className="n">IL ({days}d)</th><th className="n">Net ({days}d)</th></tr>
                </thead>
                <tbody>
                  {pools.map((p, i) => (
                    <tr key={p.poolAddress + i}>
                      <td><span className="coin-sym">{p.dex || '-'}</span></td>
                      <td className="n">{compact(p.liquidityUsd)}</td>
                      <td className="n">{compact(p.volume24hUsd)}</td>
                      <td className="n dim">{p.feeRatePct}%</td>
                      <td className="n good">{fmtPctC(p.feeAprPct)}</td>
                      <td className={`n ${p.priceChangePct >= 0 ? 'good' : 'bad'}`}>{p.priceChangePct >= 0 ? '+' : ''}{p.priceChangePct.toFixed(1)}%</td>
                      <td className="n bad">{p.impermanentLossPct.toFixed(2)}%</td>
                      <td className={`n ${p.netOverWindowPct >= 0 ? 'good' : 'bad'}`}>{p.netOverWindowPct >= 0 ? '+' : ''}{fmtPctC(p.netOverWindowPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="foot">Fee APR = 24h fees ÷ liquidity, annualized (fee tier approximated by DEX). IL from the price ratio over the window. Net = fees earned over the window minus IL. Coingecko onchain data.</p>
          </div>
        )
      )}
      {!pools && !loading && !err && (
        <div className="intro"><h1>Fees vs <em>impermanent loss</em>.</h1><p>Search a token to compare its LP pools: which pool actually pays you after impermanent loss, using real volume and price history.</p></div>
      )}
    </section>
  );
}

function FundingMonitor() {
  const [coin, setCoin] = useState<(typeof FUNDING_COIN_OPTS)[number]>('SOL');
  const [rep, setRep] = useState<FundingReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    setLoading(true);
    setErr(null);
    fetch(`${API}/api/funding?coin=${coin}`)
      .then((r) => r.json())
      .then((j) => { if (!on) return; if (j.error) setErr(j.error); else setRep(j); })
      .catch(() => on && setErr('failed'))
      .finally(() => on && setLoading(false));
    return () => { on = false; };
  }, [coin]);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Funding and basis monitor</h2>
          <p className="dim sm">Perpetual funding rates, open interest and basis vs spot across the venues Coingecko covers. Alerts when a venue diverges.</p>
        </div>
        <div className="pills">{FUNDING_COIN_OPTS.map((c) => <button key={c} className={`pill ${coin === c ? 'on' : ''}`} onClick={() => setCoin(c)}>{c}</button>)}</div>
      </div>
      {loading && <div className="result-loading"><span className="spinner" /> Loading derivatives…</div>}
      {err && <p className="error">Error: {err}</p>}
      {rep && !loading && (
        <>
          <div className="tiles">
            <Tile label="Spot" value={`$${rep.spotUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} sub={rep.coin} />
            <Tile label="Avg funding" value={`${rep.avgFundingPct >= 0 ? '+' : ''}${rep.avgFundingPct.toFixed(4)}%`} sub="per interval" tone={rep.avgFundingPct >= 0 ? 'good' : 'bad'} />
            <Tile label="Avg basis" value={`${rep.avgBasisPct >= 0 ? '+' : ''}${rep.avgBasisPct.toFixed(3)}%`} sub="perp vs spot" tone={rep.avgBasisPct >= 0 ? 'good' : 'bad'} />
            <Tile label="Open interest" value={compact(rep.totalOpenInterestUsd)} sub={`${rep.rows.length} venues`} />
          </div>
          {rep.alerts.length > 0 && (
            <div className="card alert-card">
              <div className="card-title">⚠ Divergence alerts</div>
              <div className="alerts">{rep.alerts.slice(0, 10).map((a, i) => <span key={i} className="alert-chip">{a}</span>)}</div>
            </div>
          )}
          <div className="card tex">
            <div className="tex-wrap">
              <table className="tex-table">
                <thead><tr><th>Venue</th><th>Symbol</th><th className="n">Price</th><th className="n">Funding</th><th className="n">Basis</th><th className="n">Open interest</th></tr></thead>
                <tbody>
                  {rep.rows.slice(0, 20).map((r, i) => (
                    <tr key={r.market + r.symbol + i}>
                      <td><span className="coin-sym">{r.market}</span></td>
                      <td className="dim">{r.symbol}</td>
                      <td className="n">${r.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td className={`n ${r.fundingRatePct >= 0 ? 'good' : 'bad'}`}>{r.fundingRatePct >= 0 ? '+' : ''}{r.fundingRatePct.toFixed(4)}%</td>
                      <td className={`n ${r.basisPct >= 0 ? 'good' : 'bad'}`}>{r.basisPct >= 0 ? '+' : ''}{r.basisPct.toFixed(3)}%</td>
                      <td className="n">{compact(r.openInterestUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="foot">{rep.dataSource} · {new Date(rep.generatedAt).toLocaleString()}</p>
          </div>
        </>
      )}
    </section>
  );
}

function SweepHeatmap({ sweep, onPick }: { sweep: SweepResult; onPick: (c: SweepCell) => void }) {
  const maxAbs = Math.max(1, ...sweep.cells.map((c) => Math.abs(c.totalPnlUsd)));
  const cellFor = (tp: number, sl: number) => sweep.cells.find((c) => c.tpPct === tp && c.slPct === sl);
  const color = (pnl: number) => {
    const a = 0.12 + 0.6 * Math.min(1, Math.abs(pnl) / maxAbs);
    return pnl >= 0 ? `rgba(69,192,138,${a})` : `rgba(240,107,120,${a})`;
  };
  return (
    <div className="card">
      <div className="heat">
        <div className="heat-grid" style={{ gridTemplateColumns: `auto repeat(${sweep.slValues.length},1fr)` }}>
          <div className="heat-corner">TP ╲ SL</div>
          {sweep.slValues.map((sl) => <div key={sl} className="heat-h">{sl}%</div>)}
          {sweep.tpValues.map((tp) => (
            <Fragment key={tp}>
              <div className="heat-r">{tp}%</div>
              {sweep.slValues.map((sl) => {
                const c = cellFor(tp, sl);
                const best = sweep.best && c && c.tpPct === sweep.best.tpPct && c.slPct === sweep.best.slPct;
                return (
                  <button
                    key={sl}
                    className={`heat-cell ${best ? 'best' : ''}`}
                    style={{ background: c ? color(c.totalPnlUsd) : 'transparent' }}
                    onClick={() => c && onPick(c)}
                    title={c ? `TP ${tp}% / SL ${sl}%: win ${(c.winRate * 100).toFixed(0)}%, median ${c.medianRealized.toFixed(2)}×, ${fmtUsd(c.totalPnlUsd)}` : ''}
                  >
                    <b>{c ? `${c.medianRealized.toFixed(2)}×` : '-'}</b>
                    <span>{c ? fmtUsd(c.totalPnlUsd) : ''}</span>
                  </button>
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      {sweep.best && (
        <p className="dim" style={{ marginTop: 12 }}>
          Best by PnL: <b>TP {sweep.best.tpPct}% / SL {sweep.best.slPct}%</b> → {fmtUsd(sweep.best.totalPnlUsd)},
          median {sweep.best.medianRealized.toFixed(2)}×. Click a cell to apply it. {sweep.dataSource}.
        </p>
      )}
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className={`tile-value ${tone ? 'tone-' + tone : ''}`}>{value}</span>
      <span className="tile-sub">{sub}</span>
    </div>
  );
}

const EXIT_COLOR: Record<string, string> = {
  take_profit: 'var(--good)',
  stop_loss: 'var(--stop)',
  trailing_stop: 'var(--stop)',
  rug: 'var(--bad)',
  unresolved: 'var(--text-faint)',
};

function Scatter({ trades }: { trades: TradeResult[] }) {
  const W = 720, H = 420, pad = 48;
  const maxV = Math.max(2.2, ...trades.map((t) => Math.max(t.paperPeakMultiple, t.realizedMultiple)));
  const x = (v: number) => pad + (v / maxV) * (W - pad * 2);
  const y = (v: number) => H - pad - (v / maxV) * (H - pad * 2);
  const ticks = [0, 1, 2, Math.ceil(maxV)].filter((v, i, a) => a.indexOf(v) === i && v <= maxV);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="scatter" role="img" aria-label="Paper vs realized per trade">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} y1={pad} x2={x(t)} y2={H - pad} stroke="var(--grid)" />
          <line x1={pad} y1={y(t)} x2={W - pad} y2={y(t)} stroke="var(--grid)" />
          <text x={x(t)} y={H - pad + 18} className="tk" textAnchor="middle">{t}×</text>
          <text x={pad - 10} y={y(t) + 4} className="tk" textAnchor="end">{t}×</text>
        </g>
      ))}
      <line x1={x(0)} y1={y(0)} x2={x(maxV)} y2={y(maxV)} stroke="var(--border-strong)" strokeDasharray="4 4" />
      <line x1={pad} y1={y(1)} x2={W - pad} y2={y(1)} stroke="var(--border-strong)" />
      <text x={W / 2} y={H - 8} className="ax" textAnchor="middle">paper peak →</text>
      <text x={14} y={H / 2} className="ax" textAnchor="middle" transform={`rotate(-90 14 ${H / 2})`}>realized →</text>
      {trades.map((t) => (
        <circle key={t.id} cx={x(t.paperPeakMultiple)} cy={y(Math.max(0, t.realizedMultiple))} r={5}
          fill={EXIT_COLOR[t.exitReason] ?? 'var(--accent)'} fillOpacity={0.9} stroke="var(--bg-elev)" strokeWidth={1.5}>
          <title>{(t.symbol || t.tokenAddress.slice(0, 6))}: paper {fmtX(t.paperPeakMultiple)}, realized {fmtX(t.realizedMultiple)} ({t.exitReason}{t.sellable ? '' : ', unsellable'})</title>
        </circle>
      ))}
    </svg>
  );
}

function Legend() {
  const items = [
    { c: 'var(--good)', l: 'Take-profit' },
    { c: 'var(--stop)', l: 'Stop / trailing' },
    { c: 'var(--bad)', l: 'Rug / unsellable' },
  ];
  return <div className="legend">{items.map((i) => <span key={i.l}><i style={{ background: i.c }} /> {i.l}</span>)}</div>;
}

function TradeTable({ trades, onSelect }: { trades: TradeResult[]; onSelect?: (t: TradeResult) => void }) {
  const rows = [...trades].sort((a, b) => b.paperPeakMultiple - a.paperPeakMultiple);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Token</th><th className="num">Paper</th><th className="num">Realized</th><th>Exit</th><th className="num">Fee</th><th className="num">Slip</th><th className="num">PnL</th></tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className={onSelect && t.candles ? 'clickable' : ''} onClick={() => onSelect && t.candles && onSelect(t)}>
              <td>{t.symbol || t.tokenAddress.slice(0, 6)}</td>
              <td className="num">{t.candles ? fmtX(t.paperPeakMultiple) : '-'}</td>
              <td className="num">{t.candles ? fmtX(t.realizedMultiple) : '-'}</td>
              <td><span className="chip" style={{ color: EXIT_COLOR[t.exitReason] }}>{t.exitReason.replace('_', ' ')}{!t.sellable && t.candles ? ' ⚠' : ''}</span></td>
              <td className="num">{t.candles ? fmtUsd(t.feeUsd) : '-'}</td>
              <td className="num">{t.candles ? fmtUsd(t.slippageUsd) : '-'}</td>
              <td className={`num ${t.pnlUsd >= 0 ? 'good' : 'bad'}`}>{t.candles ? fmtUsd(t.pnlUsd) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CSS = `
*{box-sizing:border-box}
.root{color-scheme:dark;
--bg:#0a0b0a;--bg-elev:#121412;--bg-elev2:#181a18;--border:rgba(255,255,255,.08);--border-strong:rgba(255,255,255,.16);
--text:#e8ebe6;--text-dim:#9aa09a;--text-faint:#636963;
--accent:#8bf24d;--accent-2:#6fd33f;--accent-soft:rgba(139,242,77,.12);--accent-ink:#0a0f06;
--good:#58c964;--bad:#eb6263;--warn:#f0b429;--stop:#5f9be6;--grid:rgba(255,255,255,.05);
--mono:ui-monospace,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;
--r:12px;--r-lg:16px;--maxw:1120px;
background:var(--bg);color:var(--text);min-height:100vh;position:relative;overflow-x:hidden;
font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Inter,sans-serif;
-webkit-font-smoothing:antialiased;letter-spacing:-0.01em;}
.bg-orbs{position:fixed;inset:0;pointer-events:none;z-index:0;
background:radial-gradient(760px 340px at 22% -12%,rgba(139,242,77,.07),transparent 62%);}
.topbar{position:sticky;top:0;z-index:30;display:flex;justify-content:space-between;align-items:center;gap:16px;
padding:11px 24px;border-bottom:1px solid var(--border);background:rgba(10,11,10,.72);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);}
.brand{display:flex;align-items:center;gap:10px;}
.logo{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-size:18px;color:var(--accent-ink);font-weight:800;
background:var(--accent);box-shadow:0 3px 14px rgba(139,242,77,.3);}
.brand-name{font-weight:650;font-size:16px;white-space:nowrap;}
.brand{flex-shrink:0;}
.brand-tag{font-size:13px;color:var(--text-dim);padding-left:11px;border-left:1px solid var(--border);}
.topbar-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end;}
.strat-chip{display:inline-flex;align-items:center;gap:8px;background:var(--bg-elev);border:1px solid var(--border);color:var(--text-dim);border-radius:999px;padding:7px 14px;font-size:12.5px;font-weight:550;cursor:pointer;font-family:var(--mono);transition:.15s;}
.strat-chip:hover{border-color:var(--accent);color:var(--text);}
.sc-dot{width:7px;height:7px;border-radius:50%;background:var(--accent);box-shadow:0 0 8px var(--accent);flex:0 0 auto;}
.wallet{display:inline-flex;align-items:center;gap:7px;background:var(--bg-elev);border:1px solid var(--border);color:var(--text);border-radius:999px;padding:8px 15px;font-size:13px;font-weight:550;cursor:pointer;transition:.15s;font-family:var(--mono);}
.wallet:hover{border-color:var(--accent);}
.wallet.on{border-color:var(--accent);color:var(--accent);}
.wallet-wrap{position:relative;}
.wallet .caret{font-size:9px;color:var(--text-faint);margin-left:1px;}
.wallet-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:40;min-width:184px;background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:10px;box-shadow:0 12px 36px rgba(0,0,0,.5);display:flex;flex-direction:column;padding:4px;}
.wallet-menu button,.wallet-menu a{display:block;width:100%;text-align:left;background:transparent;border:0;color:var(--text);font-size:13px;font-family:inherit;padding:8px 10px;border-radius:7px;cursor:pointer;text-decoration:none;}
.wallet-menu button:hover,.wallet-menu a:hover{background:var(--bg-elev2);}
.wallet-menu .danger{color:var(--bad);}
.wm-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:7px 10px 9px;border-bottom:1px solid var(--border);margin-bottom:4px;}
.wm-addr{font-family:var(--mono);font-size:12.5px;color:var(--text-dim);}
.wm-bal{font-family:var(--mono);font-size:12.5px;color:var(--accent);font-weight:650;}
.modal.receive{max-width:360px;text-align:center;}
.receive-qr-wrap{display:flex;justify-content:center;margin:16px 0;}
.receive-qr{border-radius:12px;background:#fff;padding:10px;width:224px;height:224px;}
.receive-qr.placeholder{background:var(--bg-elev2);border:1px solid var(--border);}
.receive-addr{font-family:var(--mono);font-size:12px;color:var(--text-dim);word-break:break-all;background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:14px;}
.wallet i{width:7px;height:7px;border-radius:50%;background:var(--accent);box-shadow:0 0 8px var(--accent);}
.wallet:disabled{opacity:.6;cursor:default;}
.seg{display:flex;background:var(--bg-elev);border:1px solid var(--border);border-radius:999px;padding:3px;}
.seg button{border:0;background:transparent;color:var(--text-dim);font-size:13.5px;font-weight:550;padding:7px 17px;border-radius:999px;cursor:pointer;transition:.15s;}
.seg button.on{background:var(--accent-soft);color:var(--text);}

.workspace{position:relative;z-index:1;max-width:var(--maxw);margin:0 auto;padding:26px 24px 80px;display:grid;grid-template-columns:316px minmax(0,1fr);gap:26px;align-items:start;}
.rail{position:sticky;top:74px;}
.rail-card{background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--r-lg);padding:20px;display:flex;flex-direction:column;gap:12px;}
.rail-card h2{font-size:20px;font-weight:620;margin:0;letter-spacing:-0.02em;}
.step{font-size:11px;font-weight:650;text-transform:uppercase;letter-spacing:.08em;color:var(--text-faint);}
.step.accent{color:var(--accent);}
.presets{display:flex;gap:6px;}
.preset{flex:1;background:var(--bg);border:1px solid var(--border);color:var(--text-dim);border-radius:9px;padding:9px 6px;font-size:13px;font-weight:600;cursor:pointer;transition:.15s;}
.preset:hover{border-color:var(--border-strong);color:var(--text);}
.preset.on{background:var(--accent-soft);border-color:var(--accent);color:var(--accent);}
.rail-actions{display:flex;gap:8px;margin-top:2px;}
.rail-actions .btn{flex:1;}

.stage{min-width:0;display:flex;flex-direction:column;gap:26px;}
.stage-pick{display:flex;flex-direction:column;gap:9px;}
.stage-pick .search{width:100%;min-width:0;}
.stage-pick .search > input{padding:15px 17px;font-size:16px;border-radius:13px;box-shadow:0 2px 18px rgba(0,0,0,.22);}

.panel{background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--r-lg);padding:22px;min-width:0;}
.panel.result{background:radial-gradient(520px 200px at 50% -10%,rgba(139,242,77,.06),transparent 70%),var(--bg-elev);border-color:var(--border-strong);scroll-margin-top:84px;}
.panel.tokens{padding:20px;}
.panel-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:16px;flex-wrap:wrap;}
.panel-head h2{font-size:21px;font-weight:620;margin:0 0 4px;letter-spacing:-0.02em;display:flex;align-items:center;gap:9px;}
.dim{color:var(--text-dim);font-size:15px;line-height:1.55;margin:0;}
.dim.sm{font-size:13.5px;}
.scan-line{margin:4px 0 16px;}.scan-line b{color:var(--text);}

.intro{background:radial-gradient(520px 200px at 28% -10%,rgba(139,242,77,.08),transparent 68%),var(--bg-elev);border:1px solid var(--border);border-radius:var(--r-lg);padding:30px;}
.intro h1{font-size:34px;line-height:1.12;font-weight:680;margin:14px 0 12px;letter-spacing:-0.025em;}
.intro h1 em{font-style:normal;background:linear-gradient(120deg,var(--accent),var(--accent-2));-webkit-background-clip:text;background-clip:text;color:transparent;}
.intro p{font-size:16px;line-height:1.6;color:var(--text-dim);margin:0;max-width:640px;}
.live-badge{display:inline-flex;align-items:center;gap:7px;font-size:13px;color:var(--text-dim);background:var(--bg);border:1px solid var(--border);padding:6px 12px;border-radius:999px;}
.live-badge i{width:7px;height:7px;border-radius:50%;background:var(--good);box-shadow:0 0 0 3px rgba(69,192,138,.2);animation:pulse 2s infinite;}
@keyframes pulse{50%{opacity:.5}}
.result-loading{display:flex;align-items:center;gap:12px;background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--r-lg);padding:20px 22px;color:var(--text-dim);font-size:15px;}
.spinner{width:17px;height:17px;border-radius:50%;border:2px solid var(--border-strong);border-top-color:var(--accent);animation:spin .7s linear infinite;flex:0 0 auto;}
@keyframes spin{to{transform:rotate(360deg)}}

.pills{display:flex;gap:6px;background:var(--bg-elev);border:1px solid var(--border);border-radius:999px;padding:4px;}
.pill{border:0;background:transparent;color:var(--text-dim);font-size:14.5px;font-weight:550;padding:8px 17px;border-radius:999px;cursor:pointer;transition:.15s;}
.pill.on{background:var(--accent);color:var(--accent-ink);font-weight:650;}
.pill{text-transform:capitalize;}
.ages{margin-bottom:16px;}
.token-tabs{flex-wrap:wrap;}

.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:16px;}
.card{background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--r-lg);padding:20px;transition:border-color .2s,transform .2s;min-width:0;}
.survivor{display:flex;flex-direction:column;gap:14px;}
.survivor:hover{border-color:var(--border-strong);transform:translateY(-2px);}
.sv-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px;}
.sv-sym{font-weight:680;font-size:20px;margin-right:8px;}
.sv-name{color:var(--text-faint);font-size:13px;}
.sv-chg{font-weight:650;font-size:16.5px;font-variant-numeric:tabular-nums;}
.sv-stats{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13.5px;color:var(--text-dim);font-variant-numeric:tabular-nums;}
.sv-checks-head{font-size:12.5px;color:var(--text-faint);text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px;}
.sv-checks ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;}
.sv-checks li{display:flex;align-items:baseline;gap:8px;font-size:13.5px;}
.sv-checks .mk{font-weight:700;}
.sv-checks li.ok .mk{color:var(--good);}
.sv-checks li.bad .mk{color:var(--bad);}
.sv-checks .lb{color:var(--text);}
.sv-checks .dt{color:var(--text-faint);margin-left:auto;font-variant-numeric:tabular-nums;}
.sv-run{margin-top:4px;}

.good{color:var(--good);}.bad{color:var(--bad);}
.tone-good{color:var(--good);}.tone-bad{color:var(--bad);}.tone-warn{color:var(--warn);}

.btn{border:0;border-radius:11px;font-size:15px;font-weight:600;padding:12px 19px;cursor:pointer;transition:.15s;}
.btn.primary{background:var(--accent);color:var(--accent-ink);box-shadow:0 2px 12px rgba(139,242,77,.22);font-weight:650;}
.btn.primary:hover{filter:brightness(1.08);}
.btn.ghost{background:var(--bg-elev2);color:var(--text);border:1px solid var(--border);}
.btn.ghost:hover{border-color:var(--border-strong);}
.btn:disabled{opacity:.5;cursor:default;box-shadow:none;}
.btn.sm{padding:8px 13px;font-size:13px;}
.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}

.rules{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--r-lg);padding:18px;}
.field{display:flex;flex-direction:column;gap:7px;}
.field-label{font-size:13.5px;color:var(--text-dim);}
.field-input{display:flex;align-items:center;gap:6px;background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:2px 10px 2px 2px;}
.field-input input{flex:1;width:100%;background:transparent;border:0;color:var(--text);padding:10px 10px;font-size:16px;font-variant-numeric:tabular-nums;outline:none;}
.field-input i{color:var(--text-faint);font-style:normal;font-size:13px;}
.search{position:relative;flex:1;min-width:280px;}
.search > input{width:100%;background:var(--bg-elev);border:1px solid var(--border);border-radius:11px;color:var(--text);padding:12px 15px;font-size:15px;outline:none;}
.search > input:focus{border-color:var(--accent);}
.rail .rules{background:transparent;border:0;padding:0;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}
.rail .entry-filters{margin-top:4px;}
.search-pop{position:absolute;top:calc(100% + 6px);left:0;right:0;z-index:40;background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:12px;box-shadow:0 12px 42px rgba(0,0,0,.55);overflow:hidden auto;max-height:340px;}
.search-empty{padding:14px;color:var(--text-dim);font-size:13.5px;}
.search-row{display:flex;align-items:center;gap:10px;width:100%;background:transparent;border:0;border-bottom:1px solid var(--border);color:var(--text);padding:10px 14px;cursor:pointer;text-align:left;font-size:14px;}
.search-row:last-child{border-bottom:0;}
.search-row:hover{background:var(--bg-elev2);}
.search-row:disabled{opacity:.6;cursor:default;}
.search-row img{width:22px;height:22px;border-radius:50%;flex:0 0 auto;object-fit:cover;}
.search-sym{font-weight:650;}
.search-name{color:var(--text-faint);font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px;}
.search-price{margin-left:auto;font-family:var(--mono);font-size:13px;}
.search-chg{font-family:var(--mono);font-size:12.5px;min-width:58px;text-align:right;}

.error{color:var(--bad);font-size:15px;}
.empty{background:var(--bg-elev);border:1px dashed var(--border-strong);border-radius:var(--r-lg);padding:22px;color:var(--text-dim);font-size:15px;line-height:1.6;}
.skeleton-row{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:16px;}
.skeleton{height:230px;border-radius:var(--r-lg);background:linear-gradient(90deg,var(--bg-elev),var(--bg-elev2),var(--bg-elev));background-size:200% 100%;animation:sh 1.3s infinite;}
@keyframes sh{0%{background-position:200% 0}100%{background-position:-200% 0}}

.reality-check{text-align:center;padding:32px 16px 28px;margin-bottom:16px;border:1px solid var(--border);border-radius:var(--r-lg);
background:radial-gradient(420px 180px at 50% 0%,rgba(139,242,77,.08),transparent 70%),linear-gradient(180deg,var(--bg-elev),var(--bg-elev2));}
.rc-label{font-size:12.5px;color:var(--text-dim);text-transform:uppercase;letter-spacing:.09em;}
.rc-num{font-family:var(--mono);font-size:68px;font-weight:720;line-height:1.05;letter-spacing:-0.02em;margin:8px 0 14px;transition:color .5s;}
.rc-reveal{opacity:0;transform:translateY(8px);transition:opacity .55s ease,transform .55s ease;display:flex;gap:12px;justify-content:center;flex-wrap:wrap;}
.rc-reveal.show{opacity:1;transform:none;}
.rc-chip{font-size:13px;border:1px solid currentColor;border-radius:999px;padding:4px 12px;font-weight:550;}
.reality{display:flex;gap:28px;align-items:center;flex-wrap:wrap;background:
 linear-gradient(180deg,var(--bg-elev),var(--bg-elev2));margin-bottom:16px;}
.reality-score{text-align:center;min-width:160px;}
.score-num{font-size:68px;font-weight:720;letter-spacing:-0.03em;line-height:1;}
.score-num span{font-size:22px;color:var(--text-faint);font-weight:500;}
.score-label{font-size:16px;font-weight:600;margin-top:6px;}
.score-sub{font-size:13px;color:var(--text-dim);max-width:180px;margin:4px auto 0;line-height:1.4;}
.reality-bars{flex:1;min-width:260px;}
.rb{display:flex;justify-content:space-between;font-size:14.5px;color:var(--text-dim);margin:3px 0;}
.rb-v{font-variant-numeric:tabular-nums;color:var(--text);font-weight:600;}
.reality-track{height:12px;border-radius:999px;background:var(--bg);overflow:hidden;border:1px solid var(--border);margin:8px 0;}
.reality-fill{height:100%;border-radius:999px;transition:width .6s cubic-bezier(.2,.8,.2,1);}
.reality-fill.tone-good{background:linear-gradient(90deg,var(--good),#5fd3a0);}
.reality-fill.tone-warn{background:linear-gradient(90deg,var(--warn),#f0c069);}
.reality-fill.tone-bad{background:linear-gradient(90deg,var(--bad),#f58b94);}
.reality-delta{margin-top:15px;font-size:15.5px;}

.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:14px;margin-bottom:16px;}
.tile{background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--r);padding:17px;display:flex;flex-direction:column;gap:6px;}
.tile-label{font-size:13px;color:var(--text-dim);}
.tile-value{font-size:29px;font-weight:650;letter-spacing:-0.02em;font-variant-numeric:tabular-nums;}
.tile-sub{font-size:12.5px;color:var(--text-faint);}

.heat{overflow-x:auto;}
.heat-grid{display:grid;gap:7px;min-width:440px;}
.heat-corner,.heat-h,.heat-r{font-size:12.5px;color:var(--text-dim);display:flex;align-items:center;justify-content:center;}
.heat-r{justify-content:flex-end;padding-right:8px;font-variant-numeric:tabular-nums;}
.heat-h{font-variant-numeric:tabular-nums;}
.heat-cell{border:1px solid var(--border);border-radius:11px;padding:12px 6px;display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;color:var(--text);transition:transform .12s,border-color .12s;}
.heat-cell:hover{border-color:var(--border-strong);transform:translateY(-1px);}
.heat-cell b{font-size:16px;font-weight:650;font-variant-numeric:tabular-nums;}
.heat-cell span{font-size:11.5px;color:var(--text-dim);font-variant-numeric:tabular-nums;}
.heat-cell.best{outline:2px solid var(--accent);outline-offset:-1px;}
.card-title{font-size:17px;font-weight:600;margin-bottom:4px;}
.dist{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;}
.dist-item{flex:1;min-width:84px;background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:12px 10px;display:flex;flex-direction:column;gap:4px;align-items:center;}
.dist-k{font-size:11.5px;color:var(--text-faint);text-transform:uppercase;letter-spacing:.05em;}
.dist-v{font-family:var(--mono);font-size:19px;font-weight:650;}
.entry-filters{margin-top:12px;border:1px solid var(--border);border-radius:var(--r);padding:0 14px;background:var(--bg-elev);}
.entry-filters summary{cursor:pointer;padding:12px 0;font-size:13.5px;color:var(--text-dim);}
.entry-filters .rules{margin:0 0 14px;background:transparent;border:0;padding:0;}
.funnel{display:flex;flex-direction:column;margin-top:10px;}
.funnel-row{display:flex;justify-content:space-between;align-items:center;font-size:13.5px;border-bottom:1px solid var(--border);padding:8px 0;}
.funnel-row b{font-family:var(--mono);}
.chart-card{margin-bottom:16px;}
.scatter{width:100%;height:auto;display:block;margin-top:8px;}
.tk{fill:var(--text-faint);font-size:12px;font-variant-numeric:tabular-nums;}
.ax{fill:var(--text-dim);font-size:13px;}
.legend{display:flex;gap:18px;flex-wrap:wrap;margin-top:12px;font-size:13.5px;color:var(--text-dim);}
.legend i{display:inline-block;width:9px;height:9px;border-radius:50%;vertical-align:middle;margin-right:5px;}

.table-wrap{overflow-x:auto;margin-top:10px;}
table{width:100%;border-collapse:collapse;font-size:14px;}
th,td{text-align:left;padding:11px 12px;border-bottom:1px solid var(--border);white-space:nowrap;}
th{color:var(--text-faint);font-weight:500;font-size:12px;text-transform:uppercase;letter-spacing:.04em;}
.num{text-align:right;font-variant-numeric:tabular-nums;}
.chip{font-size:12.5px;border:1px solid currentColor;border-radius:999px;padding:2px 9px;}
.tex-wrap{overflow-x:auto;}
.tex-table{width:100%;border-collapse:collapse;font-size:13.5px;min-width:760px;}
.tex-table th,.tex-table td{padding:11px 12px;border-bottom:1px solid var(--border);white-space:nowrap;text-align:left;}
.tex-table th{color:var(--text-faint);font-weight:500;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;}
.tex-table td.n,.tex-table th.n{text-align:right;font-variant-numeric:tabular-nums;font-family:var(--mono);}
.tex-table td.dim{color:var(--text-dim);}
.tex-table tbody tr:hover td{background:var(--bg-elev2);}
.coin{display:flex;align-items:center;gap:9px;}
.coin img{width:22px;height:22px;border-radius:50%;object-fit:cover;background:var(--bg);flex:0 0 auto;}
.coin-ph{width:22px;height:22px;border-radius:50%;background:var(--bg-elev2);display:inline-flex;align-items:center;justify-content:center;font-size:11px;color:var(--text-dim);flex:0 0 auto;}
.coin-sym{font-weight:650;}
.coin-name{color:var(--text-faint);font-size:12px;max-width:120px;overflow:hidden;text-overflow:ellipsis;}
.chip.chain{border-color:var(--border-strong);color:var(--text-dim);}
.tex-table .go{color:var(--accent);font-weight:650;white-space:nowrap;text-align:right;}
.tex-table tr.clickable:hover .go{text-decoration:underline;}
.views{display:flex;gap:4px;justify-content:center;padding:8px 24px;border-bottom:1px solid var(--border);background:var(--bg-elev);flex-wrap:wrap;}
.views button{border:0;background:transparent;color:var(--text-dim);font-size:14px;font-weight:600;padding:8px 18px;border-radius:9px;cursor:pointer;transition:.15s;}
.views button:hover{color:var(--text);}
.views button.on{background:var(--accent-soft);color:var(--accent);}
.workspace.single{grid-template-columns:minmax(0,1fr);}
.tool-controls{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:16px;}
.tool-search{flex:1;min-width:280px;}
.field.inline{min-width:120px;}
.alert-card{border-color:var(--warn);background:rgba(240,180,41,.06);}
.alerts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;}
.alert-chip{font-size:12.5px;border:1px solid var(--warn);color:var(--warn);border-radius:999px;padding:3px 10px;font-family:var(--mono);}
.tex-table td.alert{font-weight:700;}
.btn.xs{padding:6px 12px;font-size:12.5px;}
.live-dot{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--good);font-weight:650;text-transform:uppercase;letter-spacing:.05em;}
.live-dot i{width:7px;height:7px;border-radius:50%;background:var(--good);box-shadow:0 0 8px var(--good);animation:pulse 1.6s infinite;}
tr.clickable{cursor:pointer;}
tr.clickable:hover td{background:var(--bg-elev2);}
.modal-bg{position:fixed;inset:0;background:rgba(0,0,0,.62);backdrop-filter:blur(3px);z-index:50;display:grid;place-items:center;padding:20px;}
.modal{background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:var(--r-lg);max-width:720px;width:100%;padding:22px;position:relative;}
.modal-close{position:absolute;top:14px;right:14px;background:var(--bg-elev2);border:1px solid var(--border);color:var(--text-dim);border-radius:8px;width:30px;height:30px;cursor:pointer;}
.modal.buy{max-width:430px;}
.buy-connect{width:100%;margin-top:16px;}
.buy-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px;}
.buy-quote{margin-top:14px;padding:14px 16px;}
.bq-row{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:14px;padding:5px 0;}
.bq-row span{color:var(--text-dim);}
.bq-row b{font-variant-numeric:tabular-nums;text-align:right;}
.buy-bal{margin-top:12px;}
.buy-actions{display:flex;gap:10px;margin-top:16px;justify-content:flex-end;flex-wrap:wrap;}
.buy-done{text-align:center;padding:10px 0 6px;display:flex;flex-direction:column;align-items:center;gap:12px;}
.buy-check{width:52px;height:52px;border-radius:50%;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-size:26px;font-weight:800;}
.result-modal{max-width:920px;max-height:90vh;overflow-y:auto;}
.result-bar{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;text-align:left;background:radial-gradient(420px 120px at 50% -30%,rgba(139,242,77,.07),transparent 70%),var(--bg-elev);border:1px solid var(--border-strong);border-radius:var(--r-lg);padding:14px 18px;cursor:pointer;color:var(--text);transition:.15s;}
.result-bar:hover{border-color:var(--accent);}
.rb-left{display:flex;align-items:center;gap:10px;font-size:14.5px;min-width:0;}
.rb-left b{font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.rb-right{font-size:13px;color:var(--text-dim);font-variant-numeric:tabular-nums;white-space:nowrap;}
@media(max-width:560px){.rb-right{display:none;}}
.passed-card{font:inherit;color:var(--text);width:100%;display:flex;flex-direction:column;gap:7px;text-align:left;cursor:pointer;}
.passed-card:hover{border-color:var(--accent);transform:translateY(-2px);}
.passed-card:disabled{opacity:.6;cursor:default;transform:none;}
.pc-top{display:flex;justify-content:space-between;align-items:baseline;gap:8px;}
.pc-sym{font-weight:680;font-size:19px;}
.pc-mult{font-family:var(--mono);font-weight:700;font-size:20px;}
.pc-sub{font-size:13px;color:var(--text-dim);font-variant-numeric:tabular-nums;}
.pc-cta{font-size:13px;color:var(--accent);font-weight:600;margin-top:2px;}
.consent{position:fixed;left:16px;right:16px;bottom:16px;z-index:60;margin:0 auto;max-width:720px;display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:14px;padding:14px 18px;box-shadow:0 10px 40px rgba(0,0,0,.5);}
.consent-text{font-size:13px;color:var(--text-dim);line-height:1.5;flex:1;min-width:260px;}
.consent-text b{color:var(--text);}
.consent-actions{display:flex;gap:8px;}
.tile-value,.score-num,.sv-chg,.sv-sym,.heat-cell b,.rb-v,.num,.sv-stats,.score-num span{font-family:var(--mono);}
.foot{color:var(--text-faint);font-size:12.5px;line-height:1.6;margin-top:14px;}
.page-foot{margin-top:48px;padding-top:20px;border-top:1px solid var(--border);color:var(--text-faint);font-size:13.5px;}
.page-foot a{color:var(--text-dim);}

.root.pro .bg-orbs{opacity:.3;}
.root.pro .intro{display:none;}
.root.pro .card,.root.pro .tile,.root.pro .panel{border-radius:10px;}
.root.pro .score-num{font-size:50px;}
.root.pro .reality{background:var(--bg-elev);}

@media(max-width:920px){
  .workspace{grid-template-columns:minmax(0,1fr);gap:20px;padding:20px 16px 60px;}
  .rail{position:static;}
  .topbar{padding:10px 16px;}
  .brand-tag{display:none;}
}
@media(max-width:560px){
  .strat-chip{display:none;}
  .intro h1{font-size:27px;}
  .intro{padding:22px;}
  .panel{padding:16px;}
  .reality{gap:18px;}
  .topbar{gap:10px;}
  .topbar-right{gap:7px;}
  .seg button{padding:7px 13px;font-size:13px;}
  .wallet{padding:7px 11px;}
  .views{padding:8px 12px;overflow-x:auto;flex-wrap:nowrap;justify-content:flex-start;-webkit-overflow-scrolling:touch;}
  .views button{white-space:nowrap;padding:8px 14px;flex:0 0 auto;}
  .panel-head{align-items:flex-start;}
  .tool-controls{gap:10px;}
  .tool-search{min-width:0;flex:1 1 100%;}
  .search{min-width:0;}
  .actions{width:100%;}
  .actions .btn{flex:1;}
  .panel.tokens{margin-left:-13px;margin-right:-13px;padding:14px 0;border-radius:0;border-left:0;border-right:0;}
  .panel.tokens > *{padding-left:10px;padding-right:10px;}
  .panel.tokens .card.tex{padding:0;border:0;background:transparent;}
}
`;
