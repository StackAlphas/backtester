import { ImageResponse } from 'next/og';

export const maxDuration = 30;

// Shareable result card (1200×630) — the "receipt" for a backtest, rendered as an image.
// Params: score, paper, real, win, delta, label. ASCII-only glyphs (Satori's default font has no
// network to fetch extended glyphs), and every div declares display:flex (Satori requirement).
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const score = Math.round(Number(sp.get('score')) || 0);
  const paper = (Number(sp.get('paper')) || 1).toFixed(2);
  const real = (Number(sp.get('real')) || 1).toFixed(2);
  const win = Math.round(Number(sp.get('win')) || 0);
  const delta = Math.abs(Number(sp.get('delta')) || 0).toFixed(2);
  const label = (sp.get('label') || 'Solana backtest').slice(0, 48);

  const good = Number(real) >= 1;
  const bg = '#0a0b0a';
  const accent = '#8bf24d';
  const dim = '#9aa09a';
  const realColor = good ? '#58c964' : '#eb6263';
  const F = (extra: Record<string, unknown>) => ({ display: 'flex', ...extra });

  return new ImageResponse(
    (
      <div style={F({ width: '100%', height: '100%', flexDirection: 'column', justifyContent: 'space-between', background: bg, padding: 64, fontFamily: 'sans-serif' })}>
        <div style={F({ alignItems: 'center', gap: 16 })}>
          <div style={F({ width: 52, height: 52, borderRadius: 14, background: accent, color: bg, alignItems: 'center', justifyContent: 'center', fontSize: 30, fontWeight: 800 })}>S</div>
          <div style={F({ flexDirection: 'column' })}>
            <div style={F({ color: '#e8ebe6', fontSize: 26, fontWeight: 700 })}>Stack Alpha</div>
            <div style={F({ color: dim, fontSize: 16 })}>Honest Solana backtesting</div>
          </div>
        </div>

        <div style={F({ flexDirection: 'column', gap: 10 })}>
          <div style={F({ color: dim, fontSize: 24 })}>What the chart showed, vs what you could actually bank</div>
          <div style={F({ alignItems: 'center', gap: 24 })}>
            <div style={F({ color: dim, fontSize: 96, fontWeight: 800 })}>{paper}x</div>
            <div style={F({ color: dim, fontSize: 64 })}>-&gt;</div>
            <div style={F({ color: realColor, fontSize: 128, fontWeight: 800 })}>{real}x</div>
          </div>
          <div style={F({ gap: 16, marginTop: 8 })}>
            <div style={F({ background: 'rgba(139,242,77,0.14)', color: accent, fontSize: 24, fontWeight: 700, padding: '8px 18px', borderRadius: 999 })}>Reality Score {score}/100</div>
            <div style={F({ background: 'rgba(255,255,255,0.06)', color: '#e8ebe6', fontSize: 24, padding: '8px 18px', borderRadius: 999 })}>Win {win}%</div>
            <div style={F({ background: 'rgba(235,98,99,0.14)', color: '#eb6263', fontSize: 24, padding: '8px 18px', borderRadius: 999 })}>Survivorship gap -{delta}x</div>
          </div>
        </div>

        <div style={F({ justifyContent: 'space-between', alignItems: 'center' })}>
          <div style={F({ color: '#e8ebe6', fontSize: 22 })}>{label}</div>
          <div style={F({ color: dim, fontSize: 18 })}>survivorship-bias-free | data by Coingecko</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
