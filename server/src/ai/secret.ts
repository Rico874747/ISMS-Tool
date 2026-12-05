// Verschluesselung der KI-Schluessel in der Datenbank (AES-256-GCM).
// Schluessel aus AI_SECRET_KEY, sonst aus SESSION_SECRET abgeleitet. Wird dieser geaendert, muessen die API-Schluessel neu erfasst werden.
import crypto from 'node:crypto';
import { config } from '../config.js';

let key: Buffer | null = null;
function masterKey() {
  if (!key) key = crypto.scryptSync(process.env.AI_SECRET_KEY || config.sessionSecret, 'lueg-ai-connection', 32);
  return key;
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

export function decryptSecret(enc: string | null | undefined): string | null {
  if (!enc) return null;
  const [v, iv, tag, ct] = enc.split(':');
  if (v !== 'v1') return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;   // falscher Schluessel (SESSION_SECRET geaendert)
  }
}

export const keyHint = (k: string) => (k.length > 8 ? `…${k.slice(-4)}` : '…');
