
/**
 * Dependency-free Sign-in with Solana. The wallet signs a short message; we verify the Ed25519
 * signature with Node's built-in WebCrypto (no @solana/web3.js, no tweetnacl) and bind a session
 * cookie to the pubkey. The message carries a timestamp to bound replay without a server store.
 */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Decode(s: string): Uint8Array {
  const map: Record<string, number> = {};
  for (let i = 0; i < B58.length; i++) map[B58[i]] = i;
  const bytes: number[] = [];
  for (const ch of s) {
    if (!(ch in map)) throw new Error('invalid base58');
    let carry = map[ch];
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let k = 0; k < s.length && s[k] === '1'; k++) bytes.push(0);
  return new Uint8Array(bytes.reverse());
}

export function messageIsFresh(message: string, maxAgeMs = 5 * 60 * 1000): boolean {
  const m = message.match(/ts:(\d+)/);
  if (!m) return false;
  const ts = Number(m[1]);
  return Number.isFinite(ts) && Math.abs(Date.now() - ts) < maxAgeMs;
}

export async function verifyWalletSignature(
  pubkeyB58: string,
  message: string,
  signature: number[]
): Promise<boolean> {
  try {
    const pub = base58Decode(pubkeyB58);
    if (pub.length !== 32) return false;
    const key = await crypto.subtle.importKey('raw', pub as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    const sig = new Uint8Array(signature) as BufferSource;
    const data = new TextEncoder().encode(message) as BufferSource;
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, data);
  } catch {
    return false;
  }
}

export const WALLET_COOKIE = 'sa_wallet';
