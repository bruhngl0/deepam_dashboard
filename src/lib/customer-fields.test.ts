import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  billPhoneLabel,
  buyerRowsFor,
  customerRowsFor,
  dropColumns,
  emailSearch,
  hiddenColumns,
  pendingCommissionsFor,
  phoneSearch,
  phoneText,
  referralsFor,
  restrictionsOf,
  searchVisFor,
  timelineFor,
  vendorInsightRowsFor,
  worklistItemsFor,
} from './customer-fields';
import { customerVis } from './fields';
import { openPhoneRef } from './phone-ref';
import type { CustomerRow } from './queries/customers';
import type { BuyerListRow } from './queries/buyers';
import type { TimelineEvent } from './queries/customer-timeline';
import type { Referral, PendingCommission } from './partners/queries';
import type { WorklistItem } from '@/components/worklist-row';

const customer: CustomerRow = {
  id: 7, customerCode: 'CUS-000007', phoneE164: '+919876543210', fullName: 'Asha Ramesh Kumar', email: 'asha@example.com',
  area: null, city: 'Bengaluru', dateOfBirth: null, age: null, anniversary: null, gstNo: null, panNo: null, storeName: 'Jayanagar',
  lifecycle: 'existing', lifecycleBasis: null, primaryChannel: 'meta', valueTier: 'top10', channels: ['meta'], campaigns: [],
  billCount: 3, totalSales: 125000, firstSaleAt: '2026-01-02', firstTouchAt: null, touchEstimated: false, finalRemark: null, call1Made: null,
};
const buyer: BuyerListRow = {
  id: 7, customerCode: 'CUS-000007', fullName: 'Asha Kumar', phoneE164: '+919876543210', bills: 3, visits: 2, totalSpend: 125000, units: 4,
  avgBill: 41666, firstPurchase: '2026-01-02', lastPurchase: '2026-02-02', valueTier: 'top10', storeName: 'Jayanagar', storeCount: 1,
  hasPriorHistory: true, priorBills: 9, channels: [],
};
const dialect = new PgDialect();
const render = (q: ReturnType<typeof sql>) => { const { sql: text, params } = dialect.sqlToQuery(q); return { sql: text, params }; };

describe('customer fields', () => {
  beforeEach(() => vi.stubEnv('HEMPARSHWA_INTEGRATION_TOKEN', 'k'.repeat(32)));
  afterEach(() => vi.unstubAllEnvs());

  it('hands back the very same rows when everything is Visible', () => {
    const rows = [customer];
    expect(customerRowsFor(rows, {}).rows).toBe(rows);
    expect(customerRowsFor(rows, {}).restricted).toBeNull();
    const buyers = [buyer];
    expect(buyerRowsFor(buyers, {}).rows).toBe(buyers);
    const events: TimelineEvent[] = [];
    expect(timelineFor(events, 'visible')).toBe(events);
    expect(searchVisFor({})).toBeUndefined();
    expect(restrictionsOf(customerVis({ somethingElse: 'masked' }))).toBeNull();
    const headers = ['a', 'b'];
    const csv = [[1, 2]];
    const [h, r] = dropColumns(headers, csv, hiddenColumns(null, { name: ['a'] }));
    expect(h).toBe(headers);
    expect(r).toBe(csv);
  });

  it('masks a customer row and never carries the number, only a sealed reference for Call', () => {
    const { rows, restricted } = customerRowsFor([customer], { customerName: 'masked', mobileNumber: 'masked', emailAddress: 'masked', purchaseHistory: 'masked' });
    const [row] = rows;
    expect(restricted).toEqual({ name: 'masked', phone: 'masked', email: 'masked', history: 'masked' });
    expect(row.fullName).toBe('Asha K.');
    expect(row.email).toBe('a•••@example.com');
    expect(row.phoneE164).toBe('98•••••210');
    expect(JSON.stringify(row)).not.toContain('9876543210');
    expect(JSON.stringify(row)).not.toContain('125000');
    expect(openPhoneRef(row.phoneRef)).toMatchObject({ phone: '+919876543210', kind: 'customer', id: '7' });
    expect(row).toMatchObject({ billCount: 0, totalSales: 0, firstSaleAt: null, valueTier: 'none', hasBills: true });
    // The input row is untouched.
    expect(customer.phoneE164).toBe('+919876543210');
  });

  it('leaves Hidden fields empty and only touches what is restricted', () => {
    const [row] = customerRowsFor([customer], { mobileNumber: 'hidden', emailAddress: 'hidden' }).rows;
    expect(row.phoneE164).toBe('');
    expect(row.email).toBeNull();
    expect(row.fullName).toBe('Asha Ramesh Kumar');
    expect(row.totalSales).toBe(125000);
    expect(row.phoneRef).toBeTruthy();
    // The CSV has no Call link: no reference is sealed.
    expect(customerRowsFor([customer], { mobileNumber: 'masked' }, false).rows[0].phoneRef).toBeNull();
  });

  it('masks buyer rows, zeroing purchase figures', () => {
    const [row] = buyerRowsFor([buyer], { purchaseHistory: 'hidden', mobileNumber: 'masked' }).rows;
    expect(row).toMatchObject({ bills: 0, visits: 0, totalSpend: 0, avgBill: 0, lastPurchase: null, hasPriorHistory: false, priorBills: 0, fullName: 'Asha Kumar' });
    expect(row.phoneE164).toBe('98•••••210');
  });

  it('shows bill-only phone tags without their digits', () => {
    expect(phoneText('nophone:bill:X1', 'masked')).toBe('No phone on bill');
    expect(phoneText('invalid:4012340563', 'masked')).toBe('40•••••563 (not a valid number)');
    expect(phoneText('+919876543210', 'visible')).toBe('98765 43210');
    expect(phoneText('+919876543210', 'hidden')).toBeNull();
    expect(billPhoneLabel('invalid:4012340563', 'visible')).toBe('Phone on bill not valid: 4012340563');
    expect(billPhoneLabel('invalid:4012340563', 'masked')).toBe('Phone on bill not valid: 40•••••563');
    expect(billPhoneLabel('invalid:4012340563', 'hidden')).toBeNull();
    expect(billPhoneLabel('+919876543210', 'masked')).toBeNull();
    // A bill-only tag has no number to call.
    const [row] = customerRowsFor([{ ...customer, phoneE164: 'invalid:4012340563' }], { mobileNumber: 'masked' }).rows;
    expect(row.phoneRef).toBeNull();
  });

  it('strips amounts and bill details from the timeline', () => {
    const events: TimelineEvent[] = [
      { key: 'bill-1', kind: 'bill', at: '2026-01-02T00:00:00Z', title: 'Bill JN/1', details: ['Bought: Saree'], store: 'Jayanagar', by: 'S1', amount: 5000 },
      { key: 'walkin-1', kind: 'walkin', at: '2026-01-02T00:00:00Z', title: 'Walk-in, billed JN/1', details: [], store: 'Jayanagar', by: null, amount: null },
      { key: 'call-1', kind: 'call', at: '2026-01-03T00:00:00Z', title: 'Call: interested', details: [], store: null, by: 'A', amount: null },
    ];
    const masked = timelineFor(events, 'masked');
    expect(masked[0]).toMatchObject({ title: 'Bill', details: ['Restricted'], amount: null });
    expect(masked[1].title).toBe('Walk-in, billed');
    expect(JSON.stringify(masked)).not.toMatch(/JN\/1|Saree|5000/);
    const hidden = timelineFor(events, 'hidden');
    expect(hidden.map((e) => e.kind)).toEqual(['walkin', 'call']);
  });

  it('drops Hidden columns from a CSV', () => {
    const restricted = restrictionsOf(customerVis({ customerName: 'hidden', purchaseHistory: 'masked' }));
    const drop = hiddenColumns(restricted, { name: ['Name'], history: ['Bill count'] });
    expect(drop).toEqual(['Name']);
    expect(dropColumns(['ID', 'Name', 'Bill count'], [['C1', 'Asha', 'Restricted']], drop)).toEqual([['ID', 'Bill count'], [['C1', 'Restricted']]]);
  });

  it('searches phones by full number only, and emails exactly, when they are not Visible', () => {
    const col = sql.raw('c.phone_national');
    expect(render(phoneSearch(col, ' 98765 ', undefined))).toEqual({ sql: 'c.phone_national LIKE $1', params: ['%98765%'] });
    expect(render(phoneSearch(col, '98765', 'masked'))).toEqual({ sql: 'FALSE', params: [] });
    expect(render(phoneSearch(col, '+91 98765 43210', 'hidden'))).toEqual({ sql: 'c.phone_national = $1', params: ['9876543210'] });
    const email = sql.raw('c.email');
    expect(render(emailSearch(email, 'asha', 'visible'))).toEqual({ sql: 'c.email ILIKE $1', params: ['%asha%'] });
    expect(render(emailSearch(email, ' Asha@Example.com ', 'masked'))).toEqual({ sql: 'lower(c.email) = $1', params: ['asha@example.com'] });
    expect(searchVisFor({ emailAddress: 'masked' })).toEqual({ phone: 'visible', email: 'masked' });
  });

  it('masks worklist rows and the purchase working behind the score', () => {
    const item: WorklistItem = {
      customerId: 7, fullName: 'Asha Kumar', phoneE164: '+919876543210', score: 91.5,
      components: [{ label: 'Value', points: 40, detail: '₹1,25,000 across past bills' }], contactCount: 0, lastContactedAt: null, lastOutcome: null,
      headline: '9 past bills worth ₹1,25,000', meta: 'Registered at Jayanagar',
    };
    const vis = customerVis({ mobileNumber: 'masked', purchaseHistory: 'masked' });
    const items = [item];
    expect(worklistItemsFor(items, customerVis({}), null)).toBe(items);
    const [shown] = worklistItemsFor(items, vis, restrictionsOf(vis));
    expect(shown).toMatchObject({ phoneE164: '98•••••210', headline: 'Purchase history: Restricted', score: 91.5, fullName: 'Asha Kumar' });
    expect(shown.components[0].detail).toBe('Restricted');
    expect(JSON.stringify(shown)).not.toMatch(/9876543210|1,25,000/);
  });

  it('masks vendor demand customers and keeps unlinked requests as they are', () => {
    const rows = [
      { vendor: 'V', category: 'Saree', customerId: 7, customer: 'Asha Kumar', phone: '+919876543210', requested: 2, fulfilled: 1, outstanding: 1, opportunity: 9000, status: 'open' },
      { vendor: 'V', category: 'Saree', customerId: null, customer: 'Unlinked request', phone: '—', requested: 1, fulfilled: 0, outstanding: 1, opportunity: 100, status: 'open' },
    ];
    expect(vendorInsightRowsFor(rows, { purchaseHistory: 'masked' }).rows).toBe(rows);
    const shown = vendorInsightRowsFor(rows, { customerName: 'hidden', mobileNumber: 'masked' }).rows;
    expect(shown[0]).toMatchObject({ customer: 'Customer', phone: '98•••••210', opportunity: 9000 });
    expect(shown[1]).toBe(rows[1]);
  });

  it('masks the referred customer on partner referrals, never the partner', () => {
    const referral = {
      id: 3, partnerId: 1, partnerCode: 'DPR-00001', partnerName: 'Ravi Partner', fullName: 'Asha Kumar', phone: '+919876543210', customerId: 7, customerCode: 'CUS-000007',
      commissions: [{ id: 1, voucherNo: 'JN/1', storeName: null, billedAt: '2026-01-02', billAmount: 5000, status: 'pending', net: 4500, percent: null, amount: 200, estimate: null, payoutMonth: null, note: null, paidAt: null, reference: null }],
    } as unknown as Referral;
    const list = [referral];
    expect(referralsFor(list, { emailAddress: 'hidden' }).rows).toBe(list);
    const [shown] = referralsFor(list, { customerName: 'hidden', mobileNumber: 'masked', purchaseHistory: 'masked' }).rows;
    expect(shown).toMatchObject({ fullName: 'CUS-000007', phone: '98•••••210', partnerName: 'Ravi Partner' });
    expect(shown.commissions[0]).toMatchObject({ billAmount: 0, net: 0, amount: 200, voucherNo: 'JN/1' });
    expect(openPhoneRef(shown.phoneRef)).toMatchObject({ kind: 'referral', id: '3' });
    const pending = [{ customerName: 'Asha Kumar', customerCode: null, phone: '+919876543210', billAmount: 5000, net: 4500 } as unknown as PendingCommission];
    expect(pendingCommissionsFor(pending, { customerName: 'masked', purchaseHistory: 'hidden' }).rows[0]).toMatchObject({ customerName: 'Asha K.', phone: '+919876543210', billAmount: 0, net: 0 });
  });
});
