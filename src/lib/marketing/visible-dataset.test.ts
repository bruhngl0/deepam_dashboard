import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CustomerVis } from '@/lib/fields';
import { openPhoneRef, phoneAlias } from '@/lib/phone-ref';
import { makeLead, type Lead, type Sale } from './local';
import { restoreCall, restoreLead, shownName, visibleCall, visibleClaim, visibleDriver, visibleExistingRow, visibleLead, visibleSale } from './visible-dataset';

const ALL: CustomerVis = { name: 'visible', phone: 'visible', email: 'visible', history: 'visible' };
const MASKED: CustomerVis = { name: 'masked', phone: 'masked', email: 'masked', history: 'masked' };
const HIDDEN: CustomerVis = { name: 'hidden', phone: 'hidden', email: 'hidden', history: 'hidden' };
const REAL = '+919876543210';

let saved: string | undefined;
beforeAll(() => { saved = process.env.ADMIN_SSO_SECRET; process.env.ADMIN_SSO_SECRET = 'test-secret'; });
afterAll(() => { if (saved === undefined) delete process.env.ADMIN_SSO_SECRET; else process.env.ADMIN_SSO_SECRET = saved; });

const lead = (): Lead => ({ ...makeLead({ phone: REAL, name: 'Asha Raghavan', source: 'Meta ads', email: 'asha@example.com' }), id: 'LD-1', leadCode: 'LED-1', customerCode: null });
const sale: Sale = { phone: REAL, invoice: 'MG/123', amount: 4500, date: '2026-11-02T12:00:00', store: 'MG' };
const noRealPhone = (value: unknown) => expect(JSON.stringify(value)).not.toMatch(/9876543210|98765|43210/);

describe('visibleLead', () => {
  it('returns the lead untouched when everything is Visible', () => {
    const l = lead();
    expect(visibleLead(l, ALL)).toBe(l);
  });

  it('masks name, phone and email, with a stable stand-in and a sealed reference', () => {
    const v = visibleLead(lead(), MASKED);
    expect(v.phone).toBe(phoneAlias(REAL));
    expect(v.phone.startsWith('ref:')).toBe(true);
    expect(v.phoneShown).toBe('98•••••210');
    expect(v.name).toBe('Asha R.');
    expect(v.email).toBe('a•••@example.com');
    expect(v.vis).toEqual(MASKED);
    expect(openPhoneRef(v.phoneRef)).toMatchObject({ phone: REAL, kind: 'lead', id: 'LD-1' });
    const { phoneRef: _ref, ...rest } = v; void _ref;
    expect(JSON.stringify(rest)).not.toContain('9876543210');
    // The same number on a bill gets the same stand-in, so the browser can still match leads to bills.
    expect(visibleSale(sale, MASKED).phone).toBe(v.phone);
  });

  it('leaves the number out when Hidden but keeps a reference to call it', () => {
    const v = visibleLead(lead(), HIDDEN);
    expect(v.phoneShown).toBeNull();
    expect(v.name).toBe('Restricted');
    expect(v.email).toBe('');
    expect(openPhoneRef(v.phoneRef)?.phone).toBe(REAL);
  });

  it('only adds vis when just Purchase History is restricted', () => {
    const v = visibleLead(lead(), { ...ALL, history: 'masked' });
    expect(v.phone).toBe(REAL);
    expect(v.phoneShown).toBeUndefined();
    expect(v.vis?.history).toBe('masked');
  });
});

describe('visibleSale', () => {
  it('is untouched when Visible', () => expect(visibleSale(sale, ALL)).toBe(sale));
  it('drops amount and invoice without Purchase History, keeping date and store for conversions', () => {
    const v = visibleSale(sale, { ...ALL, history: 'hidden' });
    expect(v).toMatchObject({ phone: REAL, amount: null, date: sale.date, store: 'MG' });
    expect(v.invoice).not.toContain('123');
    expect(v.invoice).toBe(visibleSale(sale, { ...ALL, history: 'masked' }).invoice);
  });
  it('replaces the phone when Mobile is not Visible', () => noRealPhone(visibleSale(sale, MASKED)));
});

describe('restoreLead', () => {
  it('puts back the stored phone, name and email, keeping the other edits', () => {
    const stored = lead();
    const shown = visibleLead(stored, MASKED);
    const edited = { ...shown, status: 'No answer' as const, name: 'Asha R.', email: 'a•••@example.com' };
    const back = restoreLead(edited, { phone: REAL, doc: stored }, MASKED);
    expect(back).toMatchObject({ phone: REAL, name: 'Asha Raghavan', email: 'asha@example.com', status: 'No answer' });
  });
  it('keeps a Visible field as edited', () => {
    const stored = lead();
    const back = restoreLead({ ...stored, name: 'Asha K' }, { phone: REAL, doc: stored }, { ...ALL, email: 'masked' });
    expect(back.name).toBe('Asha K');
  });
  it('restores a stand-in phone even for someone now Visible (stale tab)', () => {
    const stored = lead();
    expect(restoreLead({ ...stored, phone: phoneAlias(REAL)! }, { phone: REAL, doc: stored }, ALL).phone).toBe(REAL);
  });
});

describe('calls', () => {
  const call = { id: 'c1', at: '2026-11-02T10:00', salesperson: 'Ravi', outcome: 'No answer', note: '', leadId: 'LD-1', name: 'Asha Raghavan', phone: REAL };
  it('masks a logged call, matching the lead stand-in', () => {
    expect(visibleCall(call, ALL)).toBe(call);
    const v = visibleCall(call, MASKED);
    expect(v.phone).toBe(phoneAlias(REAL));
    expect(v.name).toBe('Asha R.');
  });
  it('restores a posted call from its record, or drops it', () => {
    const row = { leadId: 'LD-1', phone: phoneAlias(REAL)!, leadName: 'Asha R.' };
    expect(restoreCall(row, { phone: REAL, name: 'Asha Raghavan' }, MASKED)).toMatchObject({ phone: REAL, leadName: 'Asha Raghavan' });
    expect(restoreCall(row, undefined, MASKED)).toBeNull();
    expect(restoreCall(row, undefined, ALL)).toBeNull();
    const plain = { leadId: 'LD-1', phone: REAL, leadName: 'Asha Raghavan' };
    expect(restoreCall(plain, undefined, ALL)).toBe(plain);
  });
  it('masks a claim phone', () => {
    const claim = { leadId: 'existing-customer:4', phone: REAL, salesperson: 'Ravi' };
    expect(visibleClaim(claim, ALL)).toBe(claim);
    noRealPhone(visibleClaim(claim, MASKED));
  });
});

describe('calling lists', () => {
  it('masks a calling-list row and its bill', () => {
    const row = { id: 4, customerCode: 'CUS-1', name: 'Asha Raghavan', phone: REAL, branch: 'MG', city: '', assignedTo: null, lastCalledAt: null, lastOutcome: '', lastNote: '', followupDue: null, followupNote: '', billed: 4500 };
    expect(visibleExistingRow(row, ALL)).toBe(row);
    const v = visibleExistingRow(row, MASKED);
    expect(v).toMatchObject({ phone: '98•••••210', name: 'Asha R.', billed: null });
    noRealPhone(v);
  });
  it('masks a driver with a reference to call', () => {
    const row = { id: 9, name: 'Ravi Kumar', phone: '9876543210', calls: 0, last: null, recent: [] };
    expect(visibleDriver(row, ALL)).toBe(row);
    const v = visibleDriver(row, MASKED);
    expect(v).toMatchObject({ phone: '98•••••210', phoneShown: '98•••••210', name: 'Ravi K.' });
    expect(openPhoneRef(v.phoneRef)).toMatchObject({ phone: '9876543210', kind: 'driver', id: '9' });
    expect(visibleDriver(row, HIDDEN)).toMatchObject({ phone: '', phoneShown: null, name: 'Restricted' });
  });
  it('shows names as the OS does', () => {
    expect(shownName('Asha', 'masked')).toBe('Asha');
    expect(shownName('', 'hidden')).toBe('Restricted');
  });
});
