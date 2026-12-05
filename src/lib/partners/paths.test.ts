import { describe, expect, it } from 'vitest';
import { isPartnerRoute, toExternal, toInternal } from './paths';

const pairs: [string, string][] = [
  ['/', '/partners'],
  ['/list', '/partners/list'],
  ['/settlements/12', '/partners/settlements/12'],
  ['/payouts/export', '/partners/payouts/export'],
  ['/APR-00001', '/partners/APR-00001'],
  ['/APR-00001/documents/3', '/partners/APR-00001/documents/3'],
  ['/join', '/deepampartner'],
  ['/join/thank-you', '/deepampartner/thank-you'],
  ['/join/api/apply', '/deepampartner/api/apply'],
  ['/refer/APR-00001', '/deepampartner/APR-00001'],
  ['/refer/APR-00001/thank-you', '/deepampartner/APR-00001/thank-you'],
  ['/dashboard/abc', '/deepampartner/dashboard/abc'],
];

describe('Ananta Partners addresses', () => {
  it.each(pairs)('%s ↔ %s', (address, route) => {
    expect(toInternal(address)).toBe(route);
    expect(toExternal(route)).toBe(address);
  });
  it('keeps old Partner IDs, lowercase ids and row ids', () => {
    expect(toInternal('/dpr-00002')).toBe('/partners/dpr-00002');
    expect(toInternal('/apr-00002')).toBe('/partners/apr-00002');
    expect(toInternal('/42')).toBe('/partners/42');
  });
  it('leaves other paths alone', () => {
    for (const p of ['/crm', '/__gate', '/__gate/go', '/api/health', '/hr/employees', '/refer']) expect(toInternal(p)).toBe(p);
    expect(isPartnerRoute('/crm')).toBe(false);
    expect(isPartnerRoute('/partners/list')).toBe(true);
    expect(toExternal('/crm/buyers')).toBeNull();
  });
});
