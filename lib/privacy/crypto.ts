import crypto from 'node:crypto';

/**
 * AES-256-GCM for sensitive fields at rest (IP, precise lat/lng). The key comes from
 * SESSION_ENC_KEY (64 hex chars = 32 bytes); a derived dev fallback is used if unset so the app
 * runs locally — set a real key in production. Format: iv:tag:ciphertext (all base64).
 */
function getKey(): Buffer {
  const hex = process.env.SESSION_ENC_KEY || '';
  if (/^[0-9a-fA-F]{64}$/.test(hex)) return Buffer.from(hex, 'hex');
  return crypto.createHash('sha256').update(hex || 'stack-alpha-dev-key-change-me').digest();
}

export function encryptField(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

export function decryptField(blob: string): string {
  try {
    const [iv, tag, data] = blob.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
