/**
 * A month's payouts: per partner, the month's eligible sales and commission level, the validated commission (the
 * month's whole-month rate on each bill's net value) and the monthly bonus, then the payment and its reference.
 * Paid once the month has ended; not while a partner is on hold.
 */

import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { monthLabel } from '@/lib/partners/constants';
import { pickMonth } from '@/lib/module-filters';
import { payouts } from '@/lib/partners/queries';
import { refreshReferrals, rowsOf } from '@/lib/partners/store';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { thisMonthIst } from '@/lib/partners/rules';
import { formatCurrency, formatDate, formatNumber, formatPhone } from '@/lib/format';
import { button, control, primaryButton } from '@/components/ui';
import { markPaidAction } from '../actions';
import { Callout, Empty, Icon, Notices, Panel, PartnerHeader, Stat, td, th, tr, Who } from '../ui';
import { BASE_PATH } from '@/lib/base-path';
import { currentOwed } from '@/lib/partners/outstanding-fields';

export const dynamic = 'force-dynamic';

const shift = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export default async function PayoutsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  await refreshReferrals();
  const sp = await searchParams;
  const month = pickMonth(sp);
  const [lines, owed, [{ v: settledFrom }]] = await Promise.all([payouts(month), currentOwed(),
    db.execute(sql`SELECT COALESCE((SELECT value #>> '{}' FROM settings WHERE key = 'partner_settlements_from'), '2026-11') AS v`).then((r) => rowsOf<{ v: string }>(r))]);
  // From that month on, statements on Settlements pay partners; this page only shows the month (no Mark paid).
  const onSettlements = month >= settledFrom;
  // Vendor Outstanding (OS data visibility): what is still to pay (To pay, unpaid commission and bonus) shows ₹ ••••
  // (Masked) or is left out (Hidden).
  const hideOwed = owed.vis === 'hidden';
  const unpaidBonus = (l: (typeof lines)[number]) => (l.bonusPaid ? 0 : l.bonus);
  const toPay = lines.reduce((s, l) => s + l.validated + unpaidBonus(l), 0), paid = lines.reduce((s, l) => s + l.paid + (l.bonusPaid ? l.bonus : 0), 0);
  const open = month >= thisMonthIst();
  const back = `/partners/payouts?month=${month}`;

  return (
    <main className="mx-auto w-full max-w-[92rem] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <PartnerHeader icon="wallet" eyebrow="Ananta Partner Network" title={`Payouts · ${monthLabel(month)}`} description="Each partner's commission for the month (validated bills at the month's level rate) and the monthly bonus. Pay after the month ends, then record the payment reference."
        actions={<><span className="inline-flex overflow-hidden rounded-xl border border-line bg-surface shadow-sm"><Link href={`/partners/payouts?month=${shift(month, -1)}`} className="inline-flex items-center gap-1 px-3 py-2 text-sm font-medium text-ink hover:bg-inset"><Icon name="left" />{monthLabel(shift(month, -1))}</Link><Link href={`/partners/payouts?month=${shift(month, 1)}`} className="inline-flex items-center gap-1 border-l border-line px-3 py-2 text-sm font-medium text-ink hover:bg-inset">{monthLabel(shift(month, 1))}<Icon name="right" /></Link></span><a data-export href={`${BASE_PATH}/partners/payouts/export?month=${month}`} className={button}><Icon name="download" />Download CSV</a></>} />
      <Notices sp={sp} />
      {onSettlements && <Callout tone="info" title={`${monthLabel(month)} is paid on Settlements`}>Partners are paid from their monthly statement (verify → approve → pay) on <Link href="/partners/settlements" className="text-accent hover:underline">Settlements</Link>. This page shows the month for reference.</Callout>}
      {open && <Callout tone="info" title={`${monthLabel(month)} has not ended`}>Amounts are estimates and move with the month&rsquo;s sales and returns. They can be paid from the 1st of next month.</Callout>}


      <div className="grid gap-3 sm:grid-cols-3">
        {!hideOwed && <Stat icon="wallet" tone="wait" label="To pay" value={owed.show(formatCurrency(toPay))} highlight={owed.vis === 'visible' && toPay > 0} caption={`${formatNumber(lines.filter((l) => l.validated + unpaidBonus(l) > 0).length)} partners · commission and bonus`} />}
        <Stat icon="check" tone="good" label="Paid" value={formatCurrency(paid)} caption={`${formatNumber(lines.filter((l) => l.paid > 0).length)} partners`} />
        <Stat icon="receipt" tone="info" label="Bills in this cycle" value={formatNumber(lines.reduce((s, l) => s + l.bills, 0))} caption={`${formatCurrency(lines.reduce((s, l) => s + l.billValue, 0))} in bills`} />
      </div>

      <Panel title="Partners in this cycle" icon="users" count={lines.length} flush>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm" style={{ minWidth: '64rem' }}>
            <thead><tr>{['Partner', 'Documents', 'Bills', 'Eligible sales', ...(hideOwed ? [] : ['Commission to pay']), 'Bonus', 'Paid', 'Payment'].map((h, i, all) =>
              <th key={h} scope="col" className={`${th} ${i >= 2 && i <= all.length - 2 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={hideOwed ? 7 : 8}><Empty icon="wallet">Nothing validated into {monthLabel(month)}. Validate bills on <Link href="/partners/referrals" className="text-accent hover:underline">Referrals</Link>.</Empty></td></tr>}
              {lines.map((l) => (
                <tr key={l.partnerId} className={tr}>
                  <th scope="row" className={`${td} text-left font-normal`}><Who name={l.partnerName} sub={`${l.partnerCode ?? ''} · ${formatPhone(l.phone)}`} href={`/partners/${l.partnerCode ?? l.partnerId}`} /></th>
                  <td className={td}>{l.documentsComplete ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300"><Icon name="check" className="size-3.5" />Complete</span> : <Link href={`/partners/${l.partnerCode ?? l.partnerId}`} className="inline-flex items-center gap-1 text-xs text-amber-700 hover:underline dark:text-amber-300"><Icon name="alert" className="size-3.5" />Pending: collect before paying</Link>}</td>
                  <td className={`tnum ${td} text-right`}>{formatNumber(l.bills)}</td>
                  <td className={`tnum ${td} text-right text-ink-2`}>{formatCurrency(l.eligibleSales)}{l.commissionLevel && <span className="block text-xs text-ink-muted">Level {l.commissionLevel} · {l.commissionPercent}%</span>}</td>
                  {!hideOwed && <td className={`tnum ${td} text-right font-medium text-ink`}>{l.validated ? owed.show(formatCurrency(l.validated)) : '—'}</td>}
                  <td className={`tnum ${td} text-right ${l.bonusPaid ? 'text-ink-muted' : 'font-medium text-ink'}`}>{l.bonus ? (l.bonusPaid ? formatCurrency(l.bonus) : owed.show(formatCurrency(l.bonus))) : '—'}{l.bonus > 0 && l.bonusPaid && <span className="block text-xs">paid</span>}</td>
                  <td className={`tnum ${td} text-right`}>{l.paid || l.bonusPaid ? <>{formatCurrency(l.paid + (l.bonusPaid ? l.bonus : 0))}<span className="block text-xs text-ink-muted">{l.paidAt ? formatDate(l.paidAt) : ''}{l.references.length ? ` · ${l.references.join(', ')}` : ''}</span></> : '—'}</td>
                  <td className={td}>
                    {l.status === 'on_hold' && <span className="text-xs text-amber-700 dark:text-amber-300">On hold: payouts stopped</span>}
                    {!open && !onSettlements && l.status !== 'on_hold' && l.validated + unpaidBonus(l) > 0 && (
                      <form data-approve action={markPaidAction} className="flex gap-1">
                        <input type="hidden" name="id" value={l.partnerId} /><input type="hidden" name="month" value={month} /><input type="hidden" name="back" value={back} />
                        <input name="reference" required maxLength={120} placeholder="UTR / cheque no." className={`${control} w-40 py-1`} aria-label={`Payment reference for ${l.partnerName}`} />
                        <button type="submit" className={primaryButton}>Mark paid</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </main>
  );
}
