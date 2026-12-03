import { NextResponse } from 'next/server';
import { desc, inArray, sql } from 'drizzle-orm';
import { db } from '@/db';
import { marketingCallListContacts, marketingCalls, marketingLeads } from '@/db/schema';
import { allVisible, customerVis, requestFields, type CustomerVis } from '@/lib/fields';
import { isPhoneAlias } from '@/lib/phone-ref';
import { restoreCall, visibleCall } from '@/lib/marketing/visible-dataset';
import { OUTCOMES } from '@/lib/marketing/local';
import { SALES_NAME_HEADER, SALES_ONLY_HEADER } from '@/lib/sales-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BATCH = 500;
// The whole log: Team performance credits bills from it, so a cut-off would drop older salespeople's conversions.
const MAX_ROWS = 20000;
const IST = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

type Incoming = { id: string; leadId: string; leadName: string; phone: string; salesperson: string; outcome?: string; note?: string; at: string };

function parse(value: unknown): Incoming | null {
  const v = value as Record<string, unknown> | null;
  const str = (x: unknown, max: number) => (typeof x === 'string' && x.trim() && x.length <= max ? x.trim() : null);
  if (!v || typeof v !== 'object') return null;
  const id = str(v.id, 100), leadId = str(v.leadId, 100), leadName = str(v.leadName, 200), phone = str(v.phone, 40), salesperson = str(v.salesperson, 100), at = str(v.at, 30);
  if (!id || !leadId || !leadName || !phone || !salesperson || !at || !IST.test(at)) return null;
  const outcome = typeof v.outcome === 'string' && (OUTCOMES as readonly string[]).includes(v.outcome) ? v.outcome : undefined;
  const note = typeof v.note === 'string' ? v.note.slice(0, 2000) : '';
  return { id, leadId, leadName, phone, salesperson, outcome, note, at };
}

/**
 * The salesperson a request is limited to: undefined for an admin, null when the salesperson login no longer
 * matches anyone (refused). Set by the proxy only.
 */
function salesOnly(request: Request) {
  const employeeNumber = request.headers.get(SALES_ONLY_HEADER);
  if (!employeeNumber) return undefined;
  const name = request.headers.get(SALES_NAME_HEADER);
  try {
    return name ? decodeURIComponent(name) || null : null;
  } catch {
    return null;
  }
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Data visibility: someone shown stand-ins sends calls back with the lead's stand-in phone and masked name. The real
 * ones come from the lead (or calling-list customer) the call is on; a call on a record that cannot be found is
 * dropped rather than stored with a stand-in.
 */
async function restoreCalls(rows: Incoming[], vis: CustomerVis): Promise<Incoming[]> {
  if (allVisible(vis) && !rows.some((r) => isPhoneAlias(r.phone))) return rows;
  const leadIds = [...new Set(rows.map((r) => r.leadId).filter((id) => id.startsWith('LD-')))];
  const contactIds = [...new Set(rows.map((r) => /^existing-customer:(\d{1,15})$/.exec(r.leadId)?.[1]).filter((id): id is string => !!id).map(Number))];
  const [leads, contacts] = await Promise.all([
    leadIds.length ? db.select({ id: marketingLeads.id, phone: marketingLeads.phone, name: sql<string>`${marketingLeads.doc}->>'name'` }).from(marketingLeads).where(inArray(marketingLeads.id, leadIds)) : [],
    contactIds.length ? db.select({ id: marketingCallListContacts.id, phone: marketingCallListContacts.phone, name: marketingCallListContacts.name }).from(marketingCallListContacts).where(inArray(marketingCallListContacts.id, contactIds)) : [],
  ]);
  const known = new Map<string, { phone: string; name: string }>([
    ...leads.map((r) => [r.id, { phone: r.phone, name: r.name ?? '' }] as const),
    ...contacts.map((r) => [`existing-customer:${r.id}`, { phone: r.phone, name: r.name ?? '' }] as const),
  ]);
  return rows.map((r) => restoreCall(r, known.get(r.leadId), vis)).filter((r): r is Incoming => !!r);
}

/** Idempotent: re-sending a call id is a no-op, so clients can safely resend everything. A salesperson can only log their own calls. */
export async function POST(request: Request) {
  const own = salesOnly(request);
  if (own === null) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  const body = await request.json().catch(() => null);
  const list: unknown[] = Array.isArray(body) ? body : body ? [body] : [];
  if (!list.length || list.length > MAX_BATCH) return NextResponse.json({ error: `Send 1-${MAX_BATCH} calls.` }, { status: 422 });
  const rows = list.map(parse);
  if (rows.some((r) => !r)) return NextResponse.json({ error: 'Invalid call record.' }, { status: 422 });
  // The desk resends every call on the leads it holds; a salesperson's other people's calls are skipped, not stored.
  const allowed = await restoreCalls(own ? (rows as Incoming[]).filter((r) => same(r.salesperson, own)) : (rows as Incoming[]), customerVis(requestFields(request)));
  if (!allowed.length) return NextResponse.json({ received: rows.length, inserted: 0 });
  const values = allowed.map((r) => ({ id: r.id, leadId: r.leadId, leadName: r.leadName, phone: r.phone, salesperson: r.salesperson, outcome: r.outcome ?? null, note: r.note ?? '', calledAt: r.at }));
  const inserted = await db.insert(marketingCalls).values(values).onConflictDoNothing().returning({ id: marketingCalls.id });
  return NextResponse.json({ received: rows.length, inserted: inserted.length });
}

/** Every call for an admin; a salesperson gets only their own calls, which is all My performance needs. */
export async function GET(request: Request) {
  const own = salesOnly(request);
  if (own === null) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  const rows = await db.select().from(marketingCalls)
    .where(own ? sql`lower(${marketingCalls.salesperson}) = lower(${own})` : undefined)
    .orderBy(desc(marketingCalls.calledAt)).limit(MAX_ROWS);
  const vis = customerVis(requestFields(request));
  return NextResponse.json({ calls: rows.map((r) => visibleCall({ id: r.id, at: r.calledAt.replace(' ', 'T'), salesperson: r.salesperson, outcome: r.outcome ?? '', note: r.note, leadId: r.leadId, name: r.leadName, phone: r.phone }, vis)) });
}
