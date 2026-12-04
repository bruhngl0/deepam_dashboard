/**
 * Dashboard — all four master-sheet channels.
 *
 * A Server Component reading straight from SQL — no client data-fetching layer.
 * Filter state lives in the URL, so every view is shareable.
 *
 * Scope covers Meta, WhatsApp, Google Ads and Others (D-86). `Others` is
 * store-sourced and converts far above the digital channels, which lifts the
 * blended rate — see the note at the top of `lib/queries/dashboard.ts` before
 * quoting the headline figure as an acquisition result.
 *
 * `from`/`to` bound every sales-derived figure on the page to a period, the
 * same way every other filter narrows the customer table — see `DateRange` in
 * `lib/queries/dashboard.ts` for exactly what is and is not windowed by it.
 * Unset means the full loaded period, so nothing changes until someone picks
 * a date; the header states which period is actually showing either way, so
 * a number is never read without knowing what window produced it.
 */

import { storesLabel } from '@/lib/store-filter';
import { Suspense } from 'react';
import {
  getKpis,
  getChannelBreakdown,
  getCampaignBreakdown,
  getListOverlap,
  getStoreBreakdown,
  getStoreChannelMix,
  getCustomerValueTiers,
  getDataQuality,
  getSalesDateBounds,
  getOnlineCustomers,
  parseDateParam,
  type DateRange,
} from '@/lib/queries/dashboard';
import { getCustomers, getFilterOptions } from '@/lib/queries/customers';
import { getNewCustomerSummary, getSalesBySource } from '@/lib/queries/new-customers';
import { SalesBySourcePanel } from '@/components/sales-by-source';
import { KpiRow } from '@/components/stat-tiles';
import { ChannelPerformance } from '@/components/channel-performance';
import { CampaignTable } from '@/components/campaign-table';
import { StoreChannelMixPanel } from '@/components/store-channel-mix';
import { CustomerValuePanel } from '@/components/customer-value';
import { DataQualityPanel } from '@/components/data-quality';
import { CustomerTable } from '@/components/customer-table';
import { FilterBar, Pagination } from '@/components/filters';
import { can, canEverywhere, currentAccess, PAGES } from '@/lib/access';
import {
  formatCurrency,
  formatNumber,
  formatDate,
  VALUE_TIER_ORDER,
  type ValueTierCode,
} from '@/lib/format';
import { requireUser } from '@/lib/auth';
import { FilterSlot } from '@/components/filter-box';
import { currentFields } from '@/lib/fields';
import { customerRowsFor, searchVisFor } from '@/lib/customer-fields';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Value tiers have no enum cast the way `channel`/`lifecycle` do, so a bad
 * value in the URL would otherwise match zero rows silently rather than error.
 * Dropped instead of forwarded — a stale bookmark loses the filter, not the
 * whole page.
 */
function tierParam(value: string | undefined): ValueTierCode | undefined {
  return VALUE_TIER_ORDER.includes(value as ValueTierCode) ? (value as ValueTierCode) : undefined;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  // Before any query runs — the proxy redirect is not the boundary.
  await requireUser();
  const grant = await currentAccess();
  // Customer fields (OS data visibility): masked on the server before the table (a client component) gets them.
  const fields = await currentFields();

  const params = await searchParams;

  const from = parseDateParam(one(params.from));
  const to = parseDateParam(one(params.to));
  const store = one(params.store) ?? null;
  const range: DateRange = { from, to, store };

  const filters = {
    q: one(params.q),
    store: one(params.store),
    channel: one(params.channel),
    lifecycle: one(params.lifecycle),
    hasSales: one(params.hasSales) as 'yes' | 'no' | undefined,
    tier: tierParam(one(params.tier)),
    source: one(params.source) === 'shopify' ? ('shopify' as const) : undefined,
    from,
    to,
    sort: (one(params.sort) ?? 'sales') as 'sales' | 'recent' | 'name',
    page: Number(one(params.page) ?? 1),
    pageSize: Number(one(params.pageSize) ?? 25),
    searchVis: searchVisFor(fields),
  };

  const [
    kpis,
    channels,
    campaigns,
    overlap,
    stores,
    storeMix,
    valueTiers,
    quality,
    dateBounds,
    customers,
    options,
    online,
    newCustomers,
    salesBySource,
  ] = await Promise.all([
    getKpis(range),
    getChannelBreakdown(range),
    getCampaignBreakdown(range),
    getListOverlap(),
    getStoreBreakdown(range),
    getStoreChannelMix(range),
    getCustomerValueTiers(),
    getDataQuality(range),
    getSalesDateBounds(),
    getCustomers(filters),
    getFilterOptions(),
    getOnlineCustomers(range),
    getNewCustomerSummary(range),
    getSalesBySource(range),
  ]);

  const shownCustomers = customerRowsFor(customers.rows, fields);

  const periodFrom = from ?? dateBounds.earliest;
  const periodTo = to ?? dateBounds.latest;
  const isFullPeriod = !from && !to;
  const storeName = store ? storesLabel(store, options.stores) : null;
  // The Online customers tile opens Buyers narrowed to the Online store, for the same dates.
  const onlineHref = (() => {
    const next = new URLSearchParams({ store: 'ONLINE' });
    if (from) next.set('from', from);
    if (to) next.set('to', to);
    return `/crm/buyers?${next.toString()}`;
  })();

  // The New customers tile opens their list with the same period and store.
  const newCustomersHref = (() => {
    const next = new URLSearchParams();
    if (from) next.set('from', from);
    if (to) next.set('to', to);
    if (store) next.set('store', store);
    const qs = next.toString();
    return `/crm/new-customers${qs ? `?${qs}` : ''}`;
  })();

  return (
    <main className="mx-auto w-full max-w-[92rem] px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Dashboard</h1>
          <p className="mt-1 text-sm text-ink-2">
            Lead-to-sale attribution across Meta, WhatsApp, Google Ads and other sources.
          </p>
          {periodFrom && periodTo && (
            <p className="tnum mt-2 text-xs text-ink-muted">
              Showing {formatDate(periodFrom)} – {formatDate(periodTo)}
              {isFullPeriod
                ? ' — every bill loaded.'
                : ` of ${formatDate(dateBounds.earliest)} – ${formatDate(dateBounds.latest)} loaded.`}
              {storeName && ` · ${storeName} only.`}
              {' '}Leads and the Customer value panel are unaffected — see their own notes.
            </p>
          )}
        </div>
        <FilterSlot />
      </header>

      <KpiRow
        totalCustomers={kpis.totalCustomers}
        historicalCustomers={kpis.existingPeople}
        reactivatedCustomers={kpis.existingBuyers}
        reactivatedSales={kpis.existingRevenue}
        newCustomers={{ ...newCustomers, href: newCustomersHref }}
        grossSales={kpis.grossSales}
        totalBills={kpis.totalBills}
        online={{ ...online, href: onlineHref }}
      />

      <div className="mt-6">
        <SalesBySourcePanel
          data={salesBySource}
          newCustomersHref={(segment) => `${newCustomersHref}${newCustomersHref.includes('?') ? '&' : '?'}segment=${segment}`}
        />
      </div>

      <div className="mt-6 grid gap-3 lg:grid-cols-2">
        <ChannelPerformance rows={channels} overlap={overlap} />
        <div className="space-y-3">
          <CampaignTable rows={campaigns} readOnly={!canEverywhere(grant, PAGES.crmHome, 'edit')} />
          <section className="card rounded-2xl border border-line bg-surface p-6">
            <h2 className="text-lg font-semibold tracking-tight text-ink">By store</h2>
            <p className="mt-1 text-sm text-ink-2">
              All billed revenue, and the share traceable to a lead.
            </p>
            <table className="mt-4 w-full text-sm">
              <thead>
                <tr className="text-[11px] font-bold uppercase tracking-[0.09em] text-ink-muted">
                  <th className="pb-2 text-left font-bold">Store</th>
                  <th className="pb-2 text-right font-bold">Bills</th>
                  <th className="pb-2 text-right font-bold">Sales</th>
                  <th className="pb-2 text-right font-bold">Attributed</th>
                </tr>
              </thead>
              <tbody>
                {stores.map((s) => (
                  <tr key={s.code} className="border-t border-grid">
                    <td className="py-2.5 text-ink">
                      {s.name}
                      <span className="ml-2 text-xs text-ink-muted">{s.voucherPrefix}</span>
                    </td>
                    <td className="tnum py-2.5 text-right text-ink-2">
                      {formatNumber(s.bills)}
                    </td>
                    <td className="tnum py-2.5 text-right font-medium text-ink">
                      {formatCurrency(s.revenue)}
                    </td>
                    <td className="tnum py-2.5 text-right text-ink-2">
                      {formatCurrency(s.attributedRevenue)}
                      <span className="ml-1.5 text-xs text-ink-muted">
                        {formatNumber(s.attributedBills)} bills
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <DataQualityPanel quality={quality} />
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <StoreChannelMixPanel stores={storeMix} />
        <CustomerValuePanel data={valueTiers} />
      </div>

      <section id="customers" className="card mt-6 rounded-2xl border border-line bg-surface">
        <div className="flex flex-col gap-4 p-6 pb-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-ink">Customers</h2>
            <p className="mt-1 text-sm text-ink-2">
              Leads and existing customers together — {formatNumber(customers.total)} in this view.
            </p>
          </div>
          <Suspense
            fallback={
              <div className="flex flex-wrap gap-2" aria-hidden="true">
                {[64, 32, 32, 32, 32, 40, 28, 28].map((w, i) => (
                  <div
                    key={i}
                    className="h-9 animate-pulse rounded-xl bg-inset"
                    style={{ width: `${w * 4}px` }}
                  />
                ))}
              </div>
            }
          >
            <FilterBar channels={options.channels} canExport={can(grant, PAGES.crmHome, 'export')} />
          </Suspense>
        </div>

        {shownCustomers.restricted ? (
          <CustomerTable rows={shownCustomers.rows} restricted={shownCustomers.restricted} />
        ) : (
          <CustomerTable rows={customers.rows} />
        )}

        <Suspense
          fallback={
            <div className="flex items-center justify-between gap-3 border-t border-grid px-4 py-3">
              <div className="h-4 w-32 animate-pulse rounded bg-inset" />
              <div className="h-8 w-40 animate-pulse rounded-lg bg-inset" />
            </div>
          }
        >
          <Pagination
            page={customers.page}
            pageCount={customers.pageCount}
            total={customers.total}
            pageSize={customers.pageSize}
          />
        </Suspense>
      </section>
    </main>
  );
}
