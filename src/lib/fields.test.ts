import { describe, expect, it } from 'vitest';
import { FIELDS_HEADER, fieldsFrom, MASK, parseFields, requestFields, sees, shown, visibility } from './fields';
import { vendorRowsFor } from './vendor-fields';
import type { VendorWorkspaceRow } from './queries/vendor-workspace';

describe('data visibility fields', () => {
  it('keeps only masked and hidden keys with plain names', () => {
    expect(fieldsFrom({ salary: 'masked', attendance: 'hidden', purchaseCost: 'visible', 'x-y': 'hidden', a: 1 })).toEqual({ salary: 'masked', attendance: 'hidden' });
    expect(fieldsFrom(null)).toEqual({});
    expect(fieldsFrom(['masked'])).toEqual({});
  });

  it('reads the header, treating anything missing or unreadable as Visible', () => {
    expect(parseFields('{"salary":"hidden"}')).toEqual({ salary: 'hidden' });
    expect(parseFields('not json')).toEqual({});
    expect(parseFields(null)).toEqual({});
    expect(requestFields(new Request('http://x/', { headers: { [FIELDS_HEADER]: '{"bankDetails":"masked"}' } }))).toEqual({ bankDetails: 'masked' });
    expect(visibility({}, 'salary')).toBe('visible');
    expect(sees({ salary: 'masked' }, 'salary')).toBe(false);
  });

  it('shows the value, the mask or nothing', () => {
    expect(shown('visible', '₹ 10')).toBe('₹ 10');
    expect(shown('masked', '₹ 10', MASK.money)).toBe('₹ ••••');
    expect(shown('hidden', '₹ 10')).toBeNull();
  });
});

describe('vendor rows', () => {
  const row = { id: 'V1', company: 'A', marginPct: 31.2, outstanding: 5000, overdue: 1200, stockValue: 9 } as unknown as VendorWorkspaceRow;

  it('returns the rows untouched with no rules', () => {
    const out = vendorRowsFor([row], {});
    expect(out.rows[0]).toBe(row);
    expect(out.restricted).toEqual({});
  });

  it('nulls margin and outstanding on the server when not Visible', () => {
    const out = vendorRowsFor([row], { profitMargin: 'masked', vendorOutstanding: 'hidden' });
    expect(out.rows[0]).toMatchObject({ marginPct: null, outstanding: null, overdue: null, stockValue: 9 });
    expect(out.restricted).toEqual({ margin: 'masked', outstanding: 'hidden' });
    expect(vendorRowsFor([row], { profitMargin: 'hidden' }).rows[0]).toMatchObject({ marginPct: null, outstanding: 5000 });
  });
});
