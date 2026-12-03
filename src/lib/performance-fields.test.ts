import { describe, expect, it } from 'vitest';
import { employeeCodeOf, FIELDS_HEADER, requestUser, USER_HEADER } from './fields';
import { keepsColumns, performanceBills, performanceFrom, performanceRows, requestPerformance } from './performance-fields';

describe('the OS person', () => {
  it('reads the employee code from the OS user id', () => {
    expect(employeeCodeOf('U-DBYA0011')).toBe('DBYA0011');
    expect(employeeCodeOf('u-dbyayj')).toBe('DBYAYJ');
    expect(employeeCodeOf('DBYA0019')).toBe('DBYA0019');
    expect(employeeCodeOf('')).toBeNull();
    expect(employeeCodeOf(null)).toBeNull();
    expect(employeeCodeOf('U-not a code')).toBeNull();
    expect(requestUser(new Request('http://x/', { headers: { [USER_HEADER]: 'U-DBYA0011' } }))).toBe('U-DBYA0011');
    expect(requestUser(new Request('http://x/'))).toBeNull();
  });
});

describe('CRM Performance', () => {
  it('is Visible for everyone without a rule', () => {
    const p = performanceFrom({}, 'U-DBYA0011');
    expect(p.vis).toBe('visible');
    expect(p.of('DBYA0019')).toBe('visible');
  });

  it('always shows the viewer their own figures and narrows everyone else', () => {
    const p = performanceFrom({ performance: 'masked' }, 'U-DBYA0011');
    expect(p.me).toBe('DBYA0011');
    expect(p.of('DBYA0011', 'EMP-0004')).toBe('visible');
    expect(p.of('dbya0011')).toBe('visible');
    expect(p.of(null, 'EMP-0004')).toBe('masked');
    expect(p.of('DBYA0019')).toBe('masked');
    expect(performanceFrom({ performance: 'hidden' }, 'U-DBYA0011').of('DBYA0019')).toBe('hidden');
  });

  it('owns nothing without a signed-in OS person', () => {
    const p = performanceFrom({ performance: 'masked' }, null);
    expect(p.own('DBYA0011')).toBe(false);
    expect(p.of(undefined, null)).toBe('masked');
  });

  it('reads a route handler request', () => {
    const req = new Request('http://x/', { headers: { [FIELDS_HEADER]: '{"performance":"hidden"}', [USER_HEADER]: 'U-DBYA0011' } });
    const p = requestPerformance(req);
    expect(p.vis).toBe('hidden');
    expect(p.of('DBYA0011')).toBe('visible');
  });

  it('keeps figure columns unless Hidden with no own row', () => {
    const rows = [{ ids: ['DBYA0019'] }, { ids: ['DBYA0011'] }];
    expect(keepsColumns(performanceFrom({ performance: 'hidden' }, 'U-DBYA0011'), rows)).toBe(true);
    expect(keepsColumns(performanceFrom({ performance: 'hidden' }, 'U-DBYA0099'), rows)).toBe(false);
    expect(keepsColumns(performanceFrom({ performance: 'masked' }, null), rows)).toBe(true);
  });

  const headers = ['Employee ID', 'Name', 'Store', 'Bills', 'Net sales'];
  const rows = [['DBYA0011', 'Asha', 'MG', 10, 5000], ['DBYA0019', 'Ravi', 'JN', 4, 900]];
  const ids = [['DBYA0011', 'EMP-0001'], ['DBYA0019', 'EMP-0002']];

  it('leaves the CSV untouched without a rule', () => {
    const [h, r] = performanceRows(performanceFrom({}, null), ids, 3, headers, rows);
    expect(h).toBe(headers);
    expect(r).toBe(rows);
  });

  it('writes Restricted for everyone else on the CSV when Masked', () => {
    const [h, r] = performanceRows(performanceFrom({ performance: 'masked' }, 'U-DBYA0011'), ids, 3, headers, rows);
    expect(h).toEqual(headers);
    expect(r).toEqual([['DBYA0011', 'Asha', 'MG', 10, 5000], ['DBYA0019', 'Ravi', 'JN', 'Restricted', 'Restricted']]);
  });

  it('leaves everyone else out of the CSV when Hidden, and drops the columns when no row is the viewer', () => {
    expect(performanceRows(performanceFrom({ performance: 'hidden' }, 'U-DBYA0011'), ids, 3, headers, rows)[1])
      .toEqual([['DBYA0011', 'Asha', 'MG', 10, 5000], ['DBYA0019', 'Ravi', 'JN', '', '']]);
    expect(performanceRows(performanceFrom({ performance: 'hidden' }, 'U-DBYA0099'), ids, 3, headers, rows))
      .toEqual([['Employee ID', 'Name', 'Store'], [['DBYA0011', 'Asha', 'MG'], ['DBYA0019', 'Ravi', 'JN']]]);
  });

  it("writes one Restricted row for someone else's bills when Masked, none when Hidden", () => {
    const h = ['Date', 'Amount'];
    const r = [['2026-11-01', 100]];
    expect(performanceBills('visible', h, r)).toEqual([h, r]);
    expect(performanceBills('masked', h, r)).toEqual([h, [['Restricted', 'Restricted']]]);
    expect(performanceBills('hidden', h, r)).toEqual([h, []]);
  });
});
