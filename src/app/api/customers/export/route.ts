/**
 * Customer table — CSV export.
 *
 * Same filters as the dashboard's customer table (`getCustomersForExport`
 * shares `buildConditions` with `getCustomers`, D-76), applied to every
 * matching row rather than one page — the point of an export is the rows a
 * manager can't see on screen. Read-only: this route never writes anything,
 * so unlike the import routes it needs no destructive-action gate — but it is
 * the single highest-volume way to pull every customer's name, phone and
 * email off this app in one request, so `requireApiUser()` gates it same as
 * the import routes. `proxy.ts` already covers `/api/*`, but that check is
 * optimistic by design (Next's own docs say so); a bulk contact-data export
 * is exactly the request that shouldn't depend on it alone.
 */

import { getCustomersForExport, type CustomerFilters } from '@/lib/queries/customers';
import { parseDateParam } from '@/lib/queries/dashboard';
import {
  formatPhone,
  formatDate,
  formatDateTime,
  CHANNEL_LABEL,
  VALUE_TIER_LABEL,
  VALUE_TIER_ORDER,
  LIFECYCLE_BASIS_LABEL,
  type ValueTierCode,
} from '@/lib/format';
import { toCsv } from '@/lib/csv';
import { requireApiUser } from '@/lib/auth';
import { canAnyPage, forbidden, PATHS, requestAccess, scopedStoreParam } from '@/lib/access';
import { requestFields } from '@/lib/fields';
import { customerRowsFor, dropColumns, hiddenColumns, searchVisFor } from '@/lib/customer-fields';

export const runtime = 'nodejs';

function tierParam(value: string | null): ValueTierCode | undefined {
  return VALUE_TIER_ORDER.includes(value as ValueTierCode) ? (value as ValueTierCode) : undefined;
}

const HEADERS = [
  'Customer ID',
  'Name',
  'Contact No.',
  'Email',
  'Area',
  'City',
  'Date of birth',
  'Age',
  'Anniversary',
  'GST No',
  'PAN No',
  'Store',
  'Lifecycle',
  'Lifecycle basis',
  'Primary channel',
  'Value tier',
  'All channels',
  'Campaigns',
  'Bill count',
  'Total sales (INR)',
  'First sale at',
  'First touch at',
  'Touch estimated',
  'Follow-up outcome',
];

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof Response) return auth;

  const params = new URL(request.url).searchParams;
  // Someone limited by their OS access downloads only at the stores their export access covers (the proxy narrows
  // `store` already; this keeps the route safe on its own).
  const grant = requestAccess(request);
  if (!canAnyPage(grant, PATHS.crm, 'export')) return forbidden('You can view customers but not download them.');
  const fields = requestFields(request);
  const store = scopedStoreParam(grant, '/api/customers/export', params.getAll('store').join(',') || null);

  const filters: Omit<CustomerFilters, 'page' | 'pageSize'> = {
    q: params.get('q') ?? undefined,
    store: store ?? undefined,
    channel: params.get('channel') ?? undefined,
    lifecycle: params.get('lifecycle') ?? undefined,
    hasSales: (params.get('hasSales') as 'yes' | 'no' | null) ?? undefined,
    tier: tierParam(params.get('tier')),
    source: params.get('source') === 'shopify' ? 'shopify' : undefined,
    from: parseDateParam(params.get('from')),
    to: parseDateParam(params.get('to')),
    sort: (params.get('sort') as CustomerFilters['sort']) ?? 'sales',
    searchVis: searchVisFor(fields),
  };

  // Customer fields (OS data visibility): Masked values as on the page, Hidden columns left out.
  const { rows, restricted } = customerRowsFor(await getCustomersForExport(filters), fields, false);
  const history = (value: string | number) => (restricted?.history ? 'Restricted' : value);
  const body = toCsv(...dropColumns(
    HEADERS,
    rows.map((r) => [
      r.customerCode ?? '',
      r.fullName ?? '',
      restricted?.phone ? r.phoneE164 : formatPhone(r.phoneE164),
      r.email ?? '',
      r.area ?? '',
      r.city ?? '',
      formatDate(r.dateOfBirth),
      r.age ?? '',
      formatDate(r.anniversary),
      r.gstNo ?? '',
      r.panNo ?? '',
      r.storeName ?? '',
      r.lifecycle,
      r.lifecycleBasis ? (LIFECYCLE_BASIS_LABEL[r.lifecycleBasis] ?? r.lifecycleBasis) : '',
      r.primaryChannel ? (CHANNEL_LABEL[r.primaryChannel] ?? r.primaryChannel) : '',
      history(VALUE_TIER_LABEL[r.valueTier]),
      r.channels.map((c) => CHANNEL_LABEL[c] ?? c).join('; '),
      r.campaigns.join('; '),
      history(r.billCount),
      history(r.totalSales),
      history(r.firstSaleAt ? formatDateTime(r.firstSaleAt) : ''),
      r.firstTouchAt ? formatDateTime(r.firstTouchAt) : '',
      r.touchEstimated ? 'yes' : 'no',
      r.finalRemark ?? '',
    ]),
    hiddenColumns(restricted, { name: ['Name'], phone: ['Contact No.'], email: ['Email'], history: ['Value tier', 'Bill count', 'Total sales (INR)', 'First sale at'] }),
  ));

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="deepam-customers-${stamp}.csv"`,
    },
  });
}
