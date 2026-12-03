/**
 * Phone search for someone who may not see mobile numbers (data visibility phase D2b). Their lead lists hold only
 * stand-ins, so a typed number cannot be matched in the browser; this matches a full number on the server, against
 * the real phone, and returns only the ids of the records it belongs to. Anything short of a full number finds
 * nothing, so numbers cannot be fished out digit by digit.
 *   GET /api/marketing/find-phone?q=<number>  →  { leads: string[], existing: number[] }
 */

import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { marketingCallListContacts, marketingLeads } from '@/db/schema';
import { requireApiUser } from '@/lib/auth';
import { fullPhoneQuery } from '@/lib/fields';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof Response) return auth;
  const full = fullPhoneQuery(new URL(request.url).searchParams.get('q'));
  if (!full) return Response.json({ leads: [], existing: [] }, { headers: { 'cache-control': 'no-store' } });
  const phone = `+91${full}`;
  const [leads, existing] = await Promise.all([
    db.select({ id: marketingLeads.id }).from(marketingLeads).where(eq(marketingLeads.phone, phone)),
    db.select({ id: marketingCallListContacts.id }).from(marketingCallListContacts).where(eq(marketingCallListContacts.phone, phone)),
  ]);
  return Response.json({ leads: leads.map((r) => r.id), existing: existing.map((r) => r.id) }, { headers: { 'cache-control': 'no-store' } });
}
