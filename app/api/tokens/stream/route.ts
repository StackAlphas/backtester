import { coingecko, type TokenFeed } from '@/lib/coingecko/onchain';

export const maxDuration = 300;

// Realtime token feed over Server-Sent Events: the server re-fetches the live Coingecko feed on an
// interval and pushes updates to the client, which updates the table in realtime (EventSource).
const FEEDS: TokenFeed[] = ['new', 'trending', 'top', 'stocks'];
const INTERVAL_MS = 10_000;

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get('feed');
  const feed: TokenFeed = FEEDS.includes(raw as TokenFeed) ? (raw as TokenFeed) : 'trending';
  const enc = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    async start(controller) {
      const push = async () => {
        try {
          // Short TTL so each tick reflects fresh data (shared cache bounds the Coingecko load).
          const tokens = await coingecko.tokenList(feed, 1, INTERVAL_MS - 1500);
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ feed, tokens, at: Date.now() })}\n\n`));
        } catch (e) {
          controller.enqueue(enc.encode(`event: error\ndata: ${JSON.stringify({ error: e instanceof Error ? e.message : 'feed error' })}\n\n`));
        }
      };
      controller.enqueue(enc.encode(`retry: 5000\n\n`));
      await push(); // immediate first frame
      timer = setInterval(push, INTERVAL_MS);
      req.signal.addEventListener('abort', () => {
        if (timer) clearInterval(timer);
        try { controller.close(); } catch {}
      });
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}
