/**
 * Opaque phone references (data visibility phase D2b). When a person may not see a mobile number, the browser gets
 * the masked number plus a reference: the number sealed with AES-256-GCM under a server key, with the record it
 * belongs to and an expiry. Only the server can open it, at the moment someone clicks Call / WhatsApp
 * (/api/call), which logs who called whom. Server-only.
 */

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

const TTL_SECONDS = 12 * 60 * 60;

function key(purpose: string): Buffer | null {
  const secret = process.env.HEMPARSHWA_INTEGRATION_TOKEN || process.env.ADMIN_SSO_SECRET;
  return secret ? createHash('sha256').update(`${purpose}:${secret}`).digest() : null;
}

export type PhoneRef = { phone: string; kind: string; id: string; exp: number };

/** A sealed reference to this phone (null when the server has no key or no phone). */
export function phoneRef(phone: string | null | undefined, kind: string, id: string | number, now = Date.now()): string | null {
  const k = key('phone-ref');
  if (!k || !phone) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify({ p: phone, k: kind, i: String(id), e: Math.floor(now / 1000) + TTL_SECONDS }), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The phone and record behind a reference, or null when forged, broken or expired. */
export function openPhoneRef(token: string | null | undefined, now = Date.now()): PhoneRef | null {
  const k = key('phone-ref');
  if (!k || !token || token.length > 2000) return null;
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const v = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
    if (typeof v?.p !== 'string' || typeof v?.e !== 'number' || v.e * 1000 <= now) return null;
    return { phone: v.p, kind: String(v.k ?? ''), id: String(v.i ?? ''), exp: v.e };
  } catch {
    return null;
  }
}

/**
 * A stable stand-in for a phone number (same number → same value), for client apps that match records on the
 * phone (leads to bills) without ever seeing it. Not reversible; the server maps it back by record.
 */
export function phoneAlias(phone: string | null | undefined): string | null {
  const k = key('phone-alias');
  if (!k || !phone) return null;
  return `ref:${createHmac('sha256', k).update(phone).digest('base64url').slice(0, 22)}`;
}
export const isPhoneAlias = (value: unknown) => typeof value === 'string' && value.startsWith('ref:');

/** The national 10 digits of an Indian number (for tel: and wa.me), or the digits as they are. */
export const nationalDigits = (phone: string) => phone.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
