/**
 * Call or WhatsApp a customer, lead or driver whose number this person may not see (data visibility phase D2b).
 * The page gave them a sealed reference (lib/phone-ref.ts) instead of the number; this opens it at click time, for
 * that one record, logs who called whom (field_reveals), and sends the browser on to tel: or wa.me.
 *   GET /api/call?ref=<reference>[&via=whatsapp][&text=<message>]
 */

import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { requireApiUser } from '@/lib/auth';
import { requestUser } from '@/lib/fields';
import { nationalDigits, openPhoneRef } from '@/lib/phone-ref';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let ready: Promise<unknown> | null = null;
/** The call log: created on first use (no migration needed). */
const ensureLog = () => (ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS field_reveals (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), viewer text, kind text NOT NULL, record text NOT NULL, via text NOT NULL)`)
  .catch((e) => { ready = null; throw e; }));

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof Response) return auth;
  const params = new URL(request.url).searchParams;
  const ref = openPhoneRef(params.get('ref'));
  if (!ref) return new Response('This call link has expired. Reload the page and try again.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const via = params.get('via') === 'whatsapp' ? 'whatsapp' : 'tel';
  try {
    await ensureLog();
    await db.execute(sql`INSERT INTO field_reveals (viewer, kind, record, via) VALUES (${requestUser(request)}, ${ref.kind}, ${ref.id}, ${via})`);
  } catch (error) {
    // No call without its log line.
    console.error('[call] log failed', error instanceof Error ? error.message : error);
    return new Response('The call could not be logged; try again.', { status: 503 });
  }
  const digits = nationalDigits(ref.phone);
  const text = params.get('text')?.slice(0, 1000);
  const target = via === 'whatsapp'
    ? `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`
    : `tel:${digits.length === 10 ? `+91${digits}` : `+${digits}`}`;
  return new Response(null, { status: 302, headers: { location: target, 'cache-control': 'no-store' } });
}
