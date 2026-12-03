/**
 * Customer table — leads and existing customers in one registry.
 *
 * Server-paginated. Lead rows show *all* of their channel touches, not just the
 * attributed one. Customers imported without a lead touch remain visible and
 * are labelled "No lead record".
 *
 * Empty values render "Not provided" rather than a blank cell: 535 customers
 * have no city and most have no date of birth, and a blank cell reads as a bug
 * where an explicit label reads as a fact. (D-80)
 *
 * A buyer's value tier — Top 10%, Next 20%, Rest of buyers — sits under their
 * sales figure. It is a business-wide ranking, not scoped to this table's lead
 * population, so it stays comparable with the Customer value panel on the
 * dashboard.
 */

'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  formatCurrency,
  formatNumber,
  formatPhone,
  formatDate,
  formatDateTime,
  orNotProvided,
  CHANNEL_LABEL,
  LIFECYCLE_BASIS_LABEL,
  REMARK_LABEL,
  VALUE_TIER_LABEL,
} from '@/lib/format';
import type { CustomerRow } from '@/lib/queries/customers';
import type { CustomerRestricted, ShownCustomerRow } from '@/lib/customer-fields';
import { PhoneShown } from '@/components/phone-shown';

function Chip({
  children,
  tone = 'neutral',
  title,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'soft' | 'weak';
  title?: string;
}) {
  const tones = {
    neutral: 'bg-inset text-ink-2 border-line',
    soft: 'bg-accent-soft/40 text-ink border-transparent',
    // A classification resting on the weakest evidence must not look identical
    // to a provable one. (D-81)
    weak: 'bg-inset text-ink-muted border-dashed border-current/30',
  }[tone];

  return (
    <span
      title={title}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium transition-colors ${tones}`}
    >
      {children}
    </span>
  );
}

function LifecycleChip({ row }: { row: CustomerRow }) {
  if (row.lifecycle === 'existing') {
    const inferred = row.lifecycleBasis === 'no_lead_match';
    return (
      <Chip
        tone={inferred ? 'weak' : 'neutral'}
        title={row.lifecycleBasis ? LIFECYCLE_BASIS_LABEL[row.lifecycleBasis] : undefined}
      >
        Existing{inferred ? ' ?' : ''}
      </Chip>
    );
  }
  return <Chip tone="soft">New</Chip>;
}

function DetailField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-ink-muted">
        {label}
      </p>
      <p className="mt-1 text-sm text-ink">{value}</p>
    </div>
  );
}

/**
 * `restricted` (OS data visibility, only when something is not Visible): the server already masked the row; Hidden
 * fields are left out here and Masked purchase figures read "Restricted".
 */
function Row({ row, restricted }: { row: ShownCustomerRow; restricted?: CustomerRestricted }) {
  const [open, setOpen] = useState(false);
  const history = restricted?.history;
  const name = restricted?.name === 'hidden' ? (row.customerCode ?? 'Customer') : orNotProvided(row.fullName);

  return (
    <>
      <tr className="border-t border-grid transition-colors hover:bg-inset/60">
        <td className="px-4 py-3">
          {/* Only a lead who has actually bought has a buyer profile to open —
              `/crm/buyers/[id]` is scoped to `sales`, so linking a lead with no
              bill would hand them a 404 for a page that is correctly absent. */}
          {(row.hasBills ?? row.billCount > 0) ? (
            <Link
              href={`/crm/buyers/${row.id}`}
              className="font-medium text-ink underline-offset-2 hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {name}
            </Link>
          ) : (
            <p className="font-medium text-ink">{name}</p>
          )}
          {restricted?.email === 'hidden' ? (
            row.customerCode && <p className="tnum text-xs text-ink-muted">{row.customerCode}</p>
          ) : (
            <p className="text-xs text-ink-muted">
              {row.customerCode && <span className="tnum">{row.customerCode} · </span>}
              {row.email ?? 'No email'}
            </p>
          )}
        </td>
        <td className="px-4 py-3">
          {row.storeName ? (
            <Chip>{row.storeName}</Chip>
          ) : (
            <span className="text-sm text-ink-muted">Not provided</span>
          )}
        </td>
        <td className="tnum px-4 py-3 text-sm text-ink">
          {restricted?.phone ? <PhoneShown shown={row.phoneE164 || null} phoneRef={row.phoneRef} /> : formatPhone(row.phoneE164)}
        </td>
        <td className="px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {row.channels.length === 0 ? (
              <Chip tone="weak">No lead record</Chip>
            ) : (
              row.channels.map((c) => (
                <Chip key={c} tone={c === row.primaryChannel ? 'soft' : 'neutral'}>
                  {CHANNEL_LABEL[c] ?? c}
                </Chip>
              ))
            )}
          </div>
        </td>
        <td className="px-4 py-3">
          <LifecycleChip row={row} />
        </td>
        {history === 'hidden' ? null : history === 'masked' ? (
          <td className="tnum px-4 py-3 text-right text-sm text-ink-muted">Restricted</td>
        ) : <td className="tnum px-4 py-3 text-right text-sm font-medium text-ink">
          {row.billCount > 0 ? (
            <>
              {formatCurrency(row.totalSales)}
              {row.valueTier !== 'none' && (
                <span className="mt-0.5 block text-xs font-normal tabular-nums text-ink-muted">
                  {VALUE_TIER_LABEL[row.valueTier]}
                </span>
              )}
            </>
          ) : (
            '—'
          )}
        </td>}
        <td className="px-4 py-3 text-right">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-2 transition-colors hover:bg-inset hover:text-ink active:scale-95"
          >
            {open ? 'Hide' : 'View'}
          </button>
        </td>
      </tr>

      {open && (
        <tr className="border-t border-grid bg-inset/40">
          <td colSpan={history === 'hidden' ? 6 : 7} className="animate-[fade-in_180ms_ease] px-4 py-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <DetailField label="Area" value={orNotProvided(row.area)} />
              <DetailField label="City" value={orNotProvided(row.city)} />
              <DetailField label="Date of birth" value={formatDate(row.dateOfBirth)} />
              <DetailField label="Age" value={orNotProvided(row.age)} />
              <DetailField label="Anniversary" value={formatDate(row.anniversary)} />
              <DetailField label="GST No" value={orNotProvided(row.gstNo)} />
              <DetailField label="PAN No" value={orNotProvided(row.panNo)} />

              <DetailField
                label="Campaigns"
                value={
                  row.campaigns.length ? (
                    <span className="flex flex-wrap gap-1">
                      {row.campaigns.map((c) => (
                        <Chip key={c}>{c.replace('Varamahalakshmi — ', '')}</Chip>
                      ))}
                    </span>
                  ) : (
                    'Not provided'
                  )
                }
              />
              {history !== 'hidden' && <DetailField
                label="Bills"
                value={
                  history === 'masked'
                    ? 'Restricted'
                    : row.billCount
                    ? `${formatNumber(row.billCount)} · ${formatCurrency(row.totalSales)}`
                    : 'No purchase'
                }
              />}
              <DetailField
                label="Follow-up"
                value={
                  row.finalRemark
                    ? `${REMARK_LABEL[row.finalRemark] ?? row.finalRemark}${
                        row.call1Made === true ? ' · called' : ''
                      }`
                    : row.call1Made === true
                      ? 'Called, no outcome recorded'
                      : 'Not yet called'
                }
              />

              <DetailField
                label="First touch"
                value={
                  row.firstTouchAt ? (
                    <>
                      {formatDateTime(row.firstTouchAt)}
                      {row.touchEstimated && (
                        <span
                          className="ml-2 text-xs text-ink-muted"
                          title="No per-lead date in the source; the campaign start date is used instead."
                        >
                          estimated
                        </span>
                      )}
                    </>
                  ) : (
                    'No lead record'
                  )
                }
              />
              {history !== 'hidden' && <DetailField label="First purchase" value={history === 'masked' ? 'Restricted' : formatDateTime(row.firstSaleAt)} />}
              <DetailField
                label="Classified as"
                value={
                  row.lifecycleBasis
                    ? LIFECYCLE_BASIS_LABEL[row.lifecycleBasis] ?? row.lifecycleBasis
                    : 'Not yet classified'
                }
              />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export function CustomerTable({ rows, restricted }: { rows: ShownCustomerRow[]; restricted?: CustomerRestricted }) {
  if (rows.length === 0) {
    return (
      <div className="border-t border-grid px-4 py-16 text-center">
        <p className="text-sm font-medium text-ink">No customers match these filters</p>
        <p className="mt-1 text-sm text-ink-muted">
          Try clearing the search or widening a filter.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[64rem] text-left">
        <thead>
          <tr className="text-[11px] font-bold uppercase tracking-[0.09em] text-ink-muted">
            <th className="px-4 pb-3 font-bold">Customer</th>
            <th className="px-4 pb-3 font-bold">Store</th>
            <th className="px-4 pb-3 font-bold">Contact No.</th>
            <th className="px-4 pb-3 font-bold">Channels</th>
            <th className="px-4 pb-3 font-bold">Lifecycle</th>
            {restricted?.history !== 'hidden' && <th className="px-4 pb-3 text-right font-bold">Sales</th>}
            <th className="px-4 pb-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row key={row.id} row={row} restricted={restricted} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
