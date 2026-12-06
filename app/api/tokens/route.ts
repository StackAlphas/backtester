import { NextResponse } from 'next/server';
import { coingecko, type TokenFeed } from '@/lib/coingecko/onchain';

export const maxDuration = 60;

const FEEDS: TokenFeed[] = ['new', 'trending', 'top', 'stocks'];

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const raw = sp.get('feed');
  const feed: TokenFeed = FEEDS.includes(raw as TokenFeed) ? (raw as TokenFeed) : 'new';
  const page = Math.max(1, Number(sp.get('page')) || 1);
  try {
    const tokens = await coingecko.tokenList(feed, page);
    return NextResponse.json({ feed, page, tokens });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'token list failed' }, { status: 502 });
  }
}
