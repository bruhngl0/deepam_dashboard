/**
 * Customer fields on the CRM's own pages and exports (Hemparshwa OS data visibility, phase D2b): Customer Name,
 * Mobile Number, Email Address and Purchase History, as one person may see them.
 *
 *   Masked  name "First L.", mobile 98•••••210, email a•••@x.com, purchase history "Restricted"
 *   Hidden  left out (no value; CSV columns removed)
 *
 * Everything here runs on the server, before rows reach a client component. A mobile number that is not Visible
 * never leaves the server: the page gets its masked text plus a sealed reference (lib/phone-ref.ts) for Call.
 * With no rules every function hands back exactly what it was given (same objects), so pages stay byte-for-byte
 * as they were.
 */

import { sql, type SQL } from 'drizzle-orm';
import {
  allVisible,
  customerVis,
  fullPhoneQuery,
  maskEmail,
  maskName,
  maskPhone,
  MASK,
  type CustomerVis,
  type Fields,
  type Visibility,
} from '@/lib/fields';
import { phoneRef } from '@/lib/phone-ref';
import { billOnlyPhone } from '@/lib/phone';
import { formatPhone } from '@/lib/format';
import type { CustomerRow } from '@/lib/queries/customers';
import type { BuyerListRow } from '@/lib/queries/buyers';
import type { TimelineEvent } from '@/lib/queries/customer-timeline';
import type { WorklistItem } from '@/components/worklist-row';
import type { VendorCustomerInsight } from '@/lib/queries/vendor-workspace';
import type { PendingCommission, Referral } from '@/lib/partners/queries';

type Limited = Exclude<Visibility, 'visible'>;
/** Only the customer fields that are not Visible; null when everything is. */
export type CustomerRestricted = Partial<Record<keyof CustomerVis, Limited>>;

export function restrictionsOf(v: CustomerVis): CustomerRestricted | null {
  if (allVisible(v)) return null;
  const out: CustomerRestricted = {};
  for (const key of ['name', 'phone', 'email', 'history'] as const) if (v[key] !== 'visible') out[key] = v[key] as Limited;
  return out;
}

/** The customer fields' visibility and restrictions for this request's fields. */
export function customerFieldsFor(fields: Fields): { vis: CustomerVis; restricted: CustomerRestricted | null } {
  const vis = customerVis(fields);
  return { vis, restricted: restrictionsOf(vis) };
}

// ── Single values ────────────────────────────────────────────────────────────

/**
 * A customer's phone (+91…, or a bill-only tag, lib/phone.ts) as page text: formatted (Visible), masked, or null
 * (Hidden). A bill-only tag carries no callable number: "No phone on bill" stays, typed digits are masked.
 */
export function phoneText(e164: string | null | undefined, vis: Visibility): string | null {
  if (vis === 'visible') return formatPhone(e164);
  if (vis === 'hidden' || !e164) return null;
  const bill = billOnlyPhone(e164);
  if (bill?.kind === 'none') return 'No phone on bill';
  if (bill?.kind === 'invalid') return `${maskPhone(bill.digits, 'masked')} (not a valid number)`;
  return maskPhone(e164, 'masked');
}

/** "Phone on bill not valid: 40•••••563" / "No phone on bill" for a bill-only tag; null for a real number or Hidden. */
export function billPhoneLabel(e164: string | null | undefined, vis: Visibility): string | null {
  const bill = billOnlyPhone(e164);
  if (!bill) return null;
  if (bill.kind === 'none') return 'No phone on bill';
  return vis === 'visible' ? `Phone on bill not valid: ${bill.digits}` : vis === 'masked' ? `Phone on bill not valid: ${maskPhone(bill.digits, 'masked')}` : null;
}

/** A sealed Call reference for a customer's phone when Mobile is not Visible (null when Visible or not callable). */
export function customerPhoneRef(e164: string | null | undefined, vis: Visibility, id: string | number | null | undefined, kind = 'customer'): string | null {
  if (vis === 'visible' || !e164 || billOnlyPhone(e164) || id === null || id === undefined) return null;
  return phoneRef(e164, kind, id);
}

/** A purchase-history value: itself (Visible), "Restricted" (Masked), null (Hidden). */
export const historyText = (formatted: string, vis: Visibility): string | null =>
  vis === 'visible' ? formatted : vis === 'masked' ? MASK.restricted : null;

/** What stands in for a Hidden name, so a row still has something to click: the Customer ID, or "Customer". */
export const nameOrId = (name: string | null, vis: Visibility, code?: string | null) =>
  vis === 'hidden' ? (code || 'Customer') : name;

// ── Rows ─────────────────────────────────────────────────────────────────────

export type ShownCustomerRow = CustomerRow & { phoneRef?: string | null; hasBills?: boolean };

/**
 * /crm customer table rows (also the CSV, with `refs` false: a file has no Call link): identity masked, purchase
 * history zeroed with `hasBills` kept for the link.
 */
export function customerRowsFor(rows: CustomerRow[], fields: Fields, refs = true): { rows: ShownCustomerRow[]; restricted: CustomerRestricted | null } {
  const { vis, restricted } = customerFieldsFor(fields);
  if (!restricted) return { rows, restricted };
  return {
    restricted,
    rows: rows.map((r) => ({
      ...r,
      fullName: maskName(r.fullName, vis.name),
      email: maskEmail(r.email, vis.email),
      ...(vis.phone !== 'visible' ? { phoneE164: phoneText(r.phoneE164, vis.phone) ?? '', phoneRef: refs ? customerPhoneRef(r.phoneE164, vis.phone, r.id) : null } : {}),
      ...(vis.history !== 'visible'
        ? { billCount: 0, totalSales: 0, firstSaleAt: null, valueTier: 'none' as const, hasBills: r.billCount > 0 }
        : {}),
    })),
  };
}

export type ShownBuyerRow = BuyerListRow & { phoneRef?: string | null };

/** /crm/buyers rows: identity masked; purchase figures zeroed (the table shows Restricted or leaves the columns out). */
export function buyerRowsFor(rows: BuyerListRow[], fields: Fields): { rows: ShownBuyerRow[]; restricted: CustomerRestricted | null } {
  const { vis, restricted } = customerFieldsFor(fields);
  if (!restricted) return { rows, restricted };
  return {
    restricted,
    rows: rows.map((r) => ({
      ...r,
      fullName: maskName(r.fullName, vis.name),
      ...(vis.phone !== 'visible' ? { phoneE164: phoneText(r.phoneE164, vis.phone) ?? '', phoneRef: customerPhoneRef(r.phoneE164, vis.phone, r.id) } : {}),
      ...(vis.history !== 'visible'
        ? { bills: 0, visits: 0, totalSpend: 0, units: 0, avgBill: 0, firstPurchase: null, lastPurchase: null, valueTier: 'none' as const, hasPriorHistory: false, priorBills: 0 }
        : {}),
    })),
  };
}

/**
 * /crm/worklist rows: identity masked; with Purchase History not Visible the headline (past bills, spend) and the
 * score's working (amounts, bill counts, days since) read "Restricted" (Masked) or are left empty (Hidden). The score
 * itself stays: it is the list's order, not a purchase figure.
 */
export function worklistItemsFor(items: WorklistItem[], vis: CustomerVis, restricted: CustomerRestricted | null): WorklistItem[] {
  if (!restricted) return items;
  const hist = vis.history === 'masked' ? MASK.restricted : '';
  return items.map((item) => ({
    ...item,
    fullName: maskName(item.fullName, vis.name),
    ...(vis.phone !== 'visible' ? { phoneE164: phoneText(item.phoneE164, vis.phone) ?? '', phoneRef: customerPhoneRef(item.phoneE164, vis.phone, item.customerId) } : {}),
    ...(vis.history !== 'visible'
      ? { headline: vis.history === 'masked' ? `Purchase history: ${MASK.restricted}` : '', components: item.components.map((c) => ({ ...c, detail: hist })) }
      : {}),
  }));
}

/**
 * Vendor customer insights (demand records): the linked customer's name and phone. An unlinked request keeps its
 * "Unlinked request" label and "—". Demand quantities and opportunity are not purchase history and stay.
 */
export function vendorInsightRowsFor(rows: VendorCustomerInsight[], fields: Fields): { rows: (VendorCustomerInsight & { phoneRef?: string | null })[]; restricted: CustomerRestricted | null } {
  const { vis, restricted } = customerFieldsFor(fields);
  if (!restricted || !(restricted.name || restricted.phone)) return { rows, restricted: null };
  return {
    restricted,
    rows: rows.map((r) => {
      if (r.customerId === null) return r;
      return {
        ...r,
        customer: r.customer === 'Unlinked request' ? r.customer : vis.name === 'hidden' ? 'Customer' : maskName(r.customer, vis.name) ?? r.customer,
        ...(vis.phone !== 'visible'
          ? { phone: r.phone === '—' ? '—' : phoneText(r.phone, vis.phone) ?? '', phoneRef: r.phone === '—' ? null : customerPhoneRef(r.phone, vis.phone, r.customerId) }
          : {}),
      };
    }),
  };
}

// ── Partner referrals (the referred customer, never the partner's own details) ──

export type ShownReferral = Referral & { phoneRef?: string | null };
export type ShownPendingCommission = PendingCommission & { phoneRef?: string | null };

/** A referred person's name as shown (a Hidden name gives the Customer ID, or "Customer": the table needs a label). */
const referredName = (name: string, vis: Visibility, code: string | null) =>
  vis === 'hidden' ? (code || 'Customer') : (maskName(name, vis) ?? name);

/**
 * Referrals with the referred customer's name and phone masked; with Purchase History not Visible their bill amounts
 * are zeroed (the table shows Restricted or leaves them out). Bill numbers and dates stay, for checking a commission
 * against the POS; the partner's commission is the partner's figure, not the customer's history, and stays too.
 */
export function referralsFor(referrals: Referral[], fields: Fields): { rows: ShownReferral[]; restricted: CustomerRestricted | null } {
  const { vis, restricted } = customerFieldsFor(fields);
  if (!restricted || !(restricted.name || restricted.phone || restricted.history)) return { rows: referrals, restricted: null };
  return {
    restricted,
    rows: referrals.map((r) => ({
      ...r,
      fullName: referredName(r.fullName, vis.name, r.customerCode),
      ...(vis.phone !== 'visible' ? { phone: phoneText(r.phone, vis.phone) ?? '', phoneRef: customerPhoneRef(r.phone, vis.phone, r.id, 'referral') } : {}),
      ...(vis.history !== 'visible' ? { commissions: r.commissions.map((c) => ({ ...c, billAmount: 0, net: 0 })) } : {}),
    })),
  };
}

/** Bills waiting for validation, with the referred customer masked the same way. */
export function pendingCommissionsFor(rows: PendingCommission[], fields: Fields): { rows: ShownPendingCommission[]; restricted: CustomerRestricted | null } {
  const { vis, restricted } = customerFieldsFor(fields);
  if (!restricted || !(restricted.name || restricted.phone || restricted.history)) return { rows, restricted: null };
  return {
    restricted,
    rows: rows.map((c) => ({
      ...c,
      customerName: referredName(c.customerName, vis.name, c.customerCode),
      ...(vis.phone !== 'visible' ? { phone: phoneText(c.phone, vis.phone) ?? '', phoneRef: null } : {}),
      ...(vis.history !== 'visible' ? { billAmount: 0, net: 0 } : {}),
    })),
  };
}

/**
 * A customer's timeline when Purchase History is not Visible: no amounts anywhere; bills keep their date and store
 * but not their number or items (Masked) or are left out (Hidden); a walk-in no longer names the bill it became.
 */
export function timelineFor(events: TimelineEvent[], history: Visibility): TimelineEvent[] {
  if (history === 'visible') return events;
  const out: TimelineEvent[] = [];
  for (const e of events) {
    if (e.kind === 'bill') {
      if (history === 'masked') out.push({ ...e, title: 'Bill', details: [MASK.restricted], amount: null });
      continue;
    }
    out.push({ ...e, amount: null, ...(e.kind === 'walkin' && e.title.startsWith('Walk-in, billed') ? { title: 'Walk-in, billed' } : {}) });
  }
  return out;
}

// ── CSV ──────────────────────────────────────────────────────────────────────

/** Leave these columns out of a CSV (by header). Same arrays back when there is nothing to drop. */
export function dropColumns<T>(headers: string[], rows: T[][], drop: string[]): [string[], T[][]] {
  const at = new Set(drop.map((h) => headers.indexOf(h)).filter((i) => i >= 0));
  if (!at.size) return [headers, rows];
  return [headers.filter((_, i) => !at.has(i)), rows.map((row) => row.filter((_, i) => !at.has(i)))];
}

/** The CSV columns a Hidden customer field takes away. */
export function hiddenColumns(restricted: CustomerRestricted | null, columns: Partial<Record<keyof CustomerVis, string[]>>): string[] {
  if (!restricted) return [];
  return (Object.keys(columns) as (keyof CustomerVis)[]).flatMap((k) => (restricted[k] === 'hidden' ? columns[k] ?? [] : []));
}

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * The phone part of a customer search. Visible: `column LIKE %q%` as before. Otherwise only a full 10-digit number
 * finds anyone, by exact match on `column` (a national-number column) on the server; anything shorter never
 * matches a phone, so numbers cannot be fished out digit by digit.
 */
export function phoneSearch(column: SQL, q: string, vis: Visibility | undefined): SQL {
  if (!vis || vis === 'visible') return sql`${column} LIKE ${`%${q.trim()}%`}`;
  const full = fullPhoneQuery(q);
  return full ? sql`${column} = ${full}` : sql`FALSE`;
}

/** The email part of a customer search. Visible: `column ILIKE %q%` as before. Otherwise an exact (case-blind) address only. */
export function emailSearch(column: SQL, q: string, vis: Visibility | undefined): SQL {
  if (!vis || vis === 'visible') return sql`${column} ILIKE ${`%${q.trim()}%`}`;
  return sql`lower(${column}) = ${q.trim().toLowerCase()}`;
}

/** Search visibility to hand a query: undefined when both are Visible (the query runs exactly as before). */
export function searchVisFor(fields: Fields): { phone: Visibility; email: Visibility } | undefined {
  const v = customerVis(fields);
  return v.phone === 'visible' && v.email === 'visible' ? undefined : { phone: v.phone, email: v.email };
}
