import { describe, expect, it } from 'vitest';
import { owedFrom, payoutCsv, requestOwed } from './outstanding-fields';
import { FIELDS_HEADER } from '@/lib/fields';

describe('partner amounts owed', () => {
  it('shows the amount, the mask or nothing', () => {
    expect(owedFrom('visible').show('₹10')).toBe('₹10');
    expect(owedFrom('masked').show('₹10')).toBe('₹ ••••');
    expect(owedFrom('hidden').show('₹10')).toBeNull();
    expect(requestOwed(new Request('http://x/')).vis).toBe('visible');
    expect(requestOwed(new Request('http://x/', { headers: { [FIELDS_HEADER]: '{"vendorOutstanding":"masked"}' } })).vis).toBe('masked');
  });

  const headers = ['Partner ID', 'Commission', 'Status'];
  const rows = [['DPR-1', 120, 'validated'], ['DPR-2', 80, 'paid']];
  const paid = (i: number) => rows[i][2] === 'paid';

  it('leaves the payout CSV untouched without a rule', () => {
    const [h, r] = payoutCsv('visible', headers, rows, paid);
    expect(h).toBe(headers);
    expect(r).toBe(rows);
  });

  it('masks unpaid commission, or drops the column', () => {
    expect(payoutCsv('masked', headers, rows, paid)).toEqual([headers, [['DPR-1', 'Restricted', 'validated'], ['DPR-2', 80, 'paid']]]);
    expect(payoutCsv('hidden', headers, rows, paid)).toEqual([['Partner ID', 'Status'], [['DPR-1', 'validated'], ['DPR-2', 'paid']]]);
  });
});
