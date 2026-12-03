/**
 * Data visibility (phase D2b) for Marketing Intelligence and its calling lists: what the browser gets for a person
 * who may not see customers' names, mobile numbers, emails or purchase history. Server-only (it seals numbers).
 *
 * The marketing client apps match leads to bills on the phone and post leads back whole, so a number that is not
 * Visible is replaced by phoneAlias (same number → same stand-in, so the joins still work), with the masked number
 * (phoneShown) and a sealed reference for Call / WhatsApp (phoneRef) on each lead. Writes go the other way through
 * restoreLead / restoreCall: the real phone, name and email come back from the database, never from the browser.
 *
 * With everything Visible each function returns its input untouched, so responses stay exactly as before.
 */

import { allVisible, maskEmail, maskName, maskPhone, maskPhonesInText, MASK, type CustomerVis, type Visibility } from '@/lib/fields';
import { phoneShown } from '@/lib/call-link';
import { isPhoneAlias, phoneAlias } from '@/lib/phone-ref';
import type { DriverRow } from './driver-views';
import type { ExistingCustomerListRow } from './existing-customer-store';
import type { Lead, Sale } from './local';

/** A name as shown: itself (Visible), first name and last initial (Masked), "Restricted" (Hidden or nothing left). */
export function shownName(name: string, vis: Visibility): string {
  if (vis === 'visible') return name;
  return maskName(name, vis) || MASK.restricted;
}

/** The stand-in for a phone the person may not see; never the number. Empty stays empty. */
export function standIn(phone: string | null | undefined, fallback: string): string {
  if (!phone) return '';
  return phoneAlias(phone) ?? `ref:none-${fallback}`;
}

/** A lead as this person may see it. Adds `vis` (and phoneShown / phoneRef when Mobile is not Visible). */
export function visibleLead(lead: Lead, vis: CustomerVis): Lead {
  if (allVisible(vis)) return lead;
  const out: Lead = { ...lead, vis };
  if (vis.phone !== 'visible') {
    const shown = phoneShown(lead.phone, vis.phone, 'lead', lead.id);
    out.phone = standIn(lead.phone, lead.id);
    out.phoneShown = shown.shown;
    out.phoneRef = shown.ref;
  }
  if (vis.name !== 'visible') out.name = shownName(lead.name, vis.name);
  if (vis.email !== 'visible') out.email = maskEmail(lead.email, vis.email) ?? '';
  return out;
}

/** A bill as this person may see it: the phone stand-in, and no amount or invoice number without Purchase History. */
export function visibleSale(sale: Sale, vis: CustomerVis): Sale {
  if (allVisible(vis)) return sale;
  const out: Sale = { ...sale };
  if (vis.phone !== 'visible') out.phone = standIn(sale.phone, 'sale');
  if (vis.history !== 'visible') {
    out.amount = null;
    out.invoice = phoneAlias(`invoice:${sale.invoice}`) ?? 'ref:none-bill';
  }
  return out;
}

export type CallRow = { id: string; at: string; salesperson: string; outcome: string; note: string; leadId: string; name: string; phone: string };

/** A logged call (GET /api/marketing/calls) as this person may see it. */
export function visibleCall<T extends CallRow>(call: T, vis: CustomerVis): T {
  if (vis.phone === 'visible' && vis.name === 'visible') return call;
  return {
    ...call,
    // The note is never posted back over the stored one (calls are insert-only), so masking a number in it is safe.
    ...(vis.phone !== 'visible' ? { phone: standIn(call.phone, call.leadId), note: maskPhonesInText(call.note, vis.phone) } : {}),
    ...(vis.name !== 'visible' ? { name: shownName(call.name, vis.name) } : {}),
  };
}

/** A claimed calling-list customer (only its phone is personal; it is matched to bills). */
export function visibleClaim<T extends { leadId: string; phone: string }>(claim: T, vis: CustomerVis): T {
  return vis.phone === 'visible' ? claim : { ...claim, phone: standIn(claim.phone, claim.leadId) };
}

/** A calling-list customer row (Marketing → Existing / Online customers). */
export function visibleExistingRow(row: ExistingCustomerListRow, vis: CustomerVis): ExistingCustomerListRow {
  if (allVisible(vis)) return row;
  return {
    ...row,
    ...(vis.phone !== 'visible' ? { phone: maskPhone(row.phone, vis.phone) ?? '' } : {}),
    ...(vis.name !== 'visible' ? { name: shownName(row.name, vis.name) } : {}),
    ...(vis.history !== 'visible' ? { billed: null } : {}),
  };
}

/** A driver on the drivers desk: masked number plus a sealed reference for Call / WhatsApp. */
export function visibleDriver(row: DriverRow, vis: CustomerVis): DriverRow {
  if (vis.phone === 'visible' && vis.name === 'visible') return row;
  const out: DriverRow = { ...row };
  if (vis.phone !== 'visible') {
    const shown = phoneShown(row.phone, vis.phone, 'driver', row.id);
    out.phone = shown.shown ?? '';
    out.phoneShown = shown.shown;
    out.phoneRef = shown.ref;
  }
  if (vis.name !== 'visible') out.name = shownName(row.name, vis.name);
  return out;
}

/**
 * A lead coming back from a person who may not see everything: the stored phone, and the stored name and email when
 * those are not Visible (what they were shown is a stand-in or a mask, never something to save).
 */
export function restoreLead(incoming: Lead, stored: { phone: string; doc: Lead }, vis: CustomerVis): Lead {
  const out: Lead = { ...incoming };
  if (vis.phone !== 'visible' || isPhoneAlias(incoming.phone)) out.phone = stored.phone;
  if (vis.name !== 'visible') out.name = stored.doc.name;
  if (vis.email !== 'visible') out.email = stored.doc.email ?? '';
  return out;
}

/** A call coming back from such a person: the real phone and name from its record, or null (drop it) when unknown. */
export function restoreCall<T extends { phone: string; leadName: string }>(row: T, stored: { phone: string; name: string } | undefined, vis: CustomerVis): T | null {
  const aliased = isPhoneAlias(row.phone);
  if (!stored) return aliased || vis.phone !== 'visible' || vis.name !== 'visible' ? null : row;
  return {
    ...row,
    ...(aliased || vis.phone !== 'visible' ? { phone: stored.phone } : {}),
    ...(vis.name !== 'visible' ? { leadName: stored.name || row.leadName } : {}),
  };
}
