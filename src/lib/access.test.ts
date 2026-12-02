import { describe, expect, it } from 'vitest';
import {
  can, canEverywhere, cleanAccess, crmStore, decide, locationsFor, narrowStores, osLocation, parseAccess, PATHS,
  scopedStoreParam, sectionOf, serializeAccess, storesFor, type Access,
} from './access';

const limited: Access = {
  [PATHS.crm]: { view: ['STR-001'], edit: ['STR-001'], export: ['STR-001', 'STR-002'] },
  [PATHS.daily]: { view: ['STR-002', 'EXHIBITION'] },
  [PATHS.hr]: { view: null },
  [PATHS.marketing]: { view: null, edit: null },
  [PATHS.partners]: { view: null, edit: null },
  [PATHS.calldesk]: {},
};

describe('access header', () => {
  it('reads no header as full access, and what the proxy wrote back as it was', () => {
    expect(parseAccess(null)).toBeNull();
    expect(parseAccess(undefined)).toBeNull();
    expect(parseAccess('')).toBeNull();
    expect(parseAccess(serializeAccess(limited))).toEqual(limited);
  });
  it('fails closed on a header it cannot read', () => {
    expect(parseAccess('not json')).toEqual({});
    expect(parseAccess('[1,2]')).toEqual({});
    expect(can(parseAccess('{"x":'), PATHS.hr, 'view')).toBe(false);
  });
  it('drops malformed entries', () => {
    expect(cleanAccess({ a: { view: null, edit: 'all', export: ['S', 3], bogus: null }, b: 5 })).toEqual({ a: { view: null, export: ['S'] } });
  });
});

describe('can / locationsFor', () => {
  it('allows everything when not limited', () => {
    expect(can(null, PATHS.partners, 'approve')).toBe(true);
    expect(can(null, PATHS.crm, 'edit', null)).toBe(true);
    expect(locationsFor(null, PATHS.crm, 'view')).toBeNull();
  });
  it('treats a missing action as not allowed', () => {
    expect(can(limited, PATHS.hr, 'edit')).toBe(false);
    expect(can(limited, PATHS.partners, 'approve')).toBe(false);
    expect(can(limited, PATHS.vendor, 'view')).toBe(false);
    expect(can(limited, PATHS.calldesk, 'edit')).toBe(false);
    expect(locationsFor(limited, PATHS.hr, 'edit')).toEqual([]);
  });
  it('limits by location', () => {
    expect(can(limited, PATHS.crm, 'edit')).toBe(true);
    expect(can(limited, PATHS.crm, 'edit', 'STR-001')).toBe(true);
    expect(can(limited, PATHS.crm, 'edit', 'STR-002')).toBe(false);
    // A record with no store is view-only for someone limited to stores.
    expect(can(limited, PATHS.crm, 'edit', null)).toBe(false);
    expect(can(limited, PATHS.marketing, 'edit', null)).toBe(true);
    expect(locationsFor(limited, PATHS.crm, 'export')).toEqual(['STR-001', 'STR-002']);
    expect(locationsFor(limited, PATHS.hr, 'view')).toBeNull();
    expect(canEverywhere(limited, PATHS.crm, 'edit')).toBe(false);
    expect(canEverywhere(limited, PATHS.marketing, 'edit')).toBe(true);
  });
});

describe('OS locations and CRM stores', () => {
  it('maps OS location ids to CRM store codes and Store IDs', () => {
    expect(crmStore('STR-001')).toEqual({ code: 'MG_ROAD', storeId: 'STR-001' });
    expect(crmStore('STR-002')).toEqual({ code: 'JAYANAGAR', storeId: 'STR-002' });
    expect(crmStore('STR-003')).toEqual({ code: 'ONLINE', storeId: 'STR-003' });
    expect(crmStore('EXHIBITION')).toEqual({ code: 'EXHIBITION', storeId: 'STR-007' });
    expect(crmStore('STR-999')).toBeNull();
    expect(storesFor(['STR-002', 'STR-001', 'NOPE'], 'code')).toEqual(['JAYANAGAR', 'MG_ROAD']);
    expect(storesFor(['EXHIBITION'], 'storeId')).toEqual(['STR-007']);
    expect(storesFor(null, 'code')).toBeNull();
  });
  it('maps CRM stores back to OS ids', () => {
    expect(osLocation('MG_ROAD')).toBe('STR-001');
    expect(osLocation('STR-007')).toBe('EXHIBITION');
    expect(osLocation('EXHIBITION')).toBe('EXHIBITION');
    expect(osLocation(null)).toBeNull();
    expect(osLocation('KN_JUHU')).toBeNull();
  });
  it('narrows a store filter to the allowed stores', () => {
    expect(narrowStores(null, null)).toBeNull();
    expect(narrowStores('A,B', null)).toBe('A,B');
    expect(narrowStores(null, ['MG_ROAD'])).toBe('MG_ROAD');
    expect(narrowStores('JAYANAGAR', ['MG_ROAD'])).toBe('MG_ROAD');
    expect(narrowStores('JAYANAGAR,MG_ROAD', ['MG_ROAD', 'ONLINE'])).toBe('MG_ROAD');
    expect(narrowStores(null, ['MG_ROAD', 'ONLINE'])).toBe('MG_ROAD,ONLINE');
  });
  it('gives each by-location request the right stores', () => {
    expect(scopedStoreParam(limited, '/crm/buyers', null)).toBe('MG_ROAD');
    expect(scopedStoreParam(limited, '/daily', 'STR-001')).toBe('STR-002,STR-007');
    expect(scopedStoreParam(limited, '/api/customers/export', 'JAYANAGAR')).toBe('JAYANAGAR');
    expect(scopedStoreParam(limited, '/hr', 'MG_ROAD')).toBe('MG_ROAD');
    expect(scopedStoreParam(null, '/crm', null)).toBeNull();
  });
});

describe('decide', () => {
  it('knows which tree path a request is', () => {
    expect(sectionOf('/crm/worklist')).toBe(PATHS.crm);
    expect(sectionOf('/api/outreach/contact')).toBe(PATHS.crm);
    expect(sectionOf('/api/import/vendor-stock/commit')).toBe(PATHS.vendor);
    expect(sectionOf('/marketing-team')).toBe(PATHS.marketing);
    expect(sectionOf('/sales/workspace')).toBeNull();
    expect(sectionOf('/api/integration/ids')).toBeNull();
  });
  it('lets anyone not limited do anything', () => {
    expect(decide(null, '/hr', 'POST')).toEqual({ ok: true });
  });
  it('refuses writes without edit, but not read-only POSTs', () => {
    expect(decide(limited, '/hr/employees/new', 'POST').ok).toBe(false);
    expect(decide(limited, '/hr/employees/import/upload', 'POST').ok).toBe(false);
    expect(decide(limited, '/api/import/vendor-stock/commit', 'POST').ok).toBe(false);
    expect(decide({ ...limited, [PATHS.vendor]: { view: null } }, '/api/import/vendor-stock/preview', 'POST').ok).toBe(true);
    expect(decide(limited, '/api/marketing/campaign-report', 'PUT').ok).toBe(true);
  });
  it('needs edit everywhere for imports', () => {
    expect(decide(limited, '/api/import/master-sheet/commit', 'POST').ok).toBe(false);
    expect(decide({ ...limited, [PATHS.crm]: { view: null, edit: null } }, '/api/import/master-sheet/commit', 'POST').ok).toBe(true);
  });
  it('needs export for downloads', () => {
    expect(decide(limited, '/hr/salespeople/export', 'GET')).toMatchObject({ ok: false, status: 403 });
    expect(decide(limited, '/partners/payouts/export', 'GET').ok).toBe(false);
    expect(decide(limited, '/api/customers/export', 'GET')).toEqual({ ok: true, scopeStore: true });
  });
  it('needs view to open a section, and narrows the by-location ones', () => {
    expect(decide(limited, '/vendor', 'GET').ok).toBe(false);
    expect(decide(limited, '/crm', 'GET')).toEqual({ ok: true, scopeStore: true });
    expect(decide(limited, '/daily', 'GET')).toEqual({ ok: true, scopeStore: true });
    expect(decide(limited, '/hr', 'GET')).toEqual({ ok: true, scopeStore: false });
  });
  it('lets partner changes through with edit or approve (the action decides which)', () => {
    expect(decide(limited, '/partners/list', 'POST').ok).toBe(true);
    expect(decide({ [PATHS.partners]: { view: null, approve: null } }, '/partners/list', 'POST').ok).toBe(true);
    expect(decide({ [PATHS.partners]: { view: null } }, '/partners/list', 'POST').ok).toBe(false);
  });
});
