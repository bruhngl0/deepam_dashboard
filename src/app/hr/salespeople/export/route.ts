/**
 * CSV for incentive work: every salesperson's figures (/hr/salespeople), or one salesperson's bills (?emp=DBYA0019, the Employee ID),
 * for the same ?from=&to=&store= as the page. Plain figures (no currency symbols) so a spreadsheet can add them up.
 */

import { requireApiUser } from '@/lib/auth';
import { can, forbidden, PAGES, requestAccess } from '@/lib/access';
import { toCsv } from '@/lib/csv';
import { billOnlyPhoneLabel } from '@/lib/phone';
import { salesPeriod, salespersonBills, salespersonStats } from '@/lib/analytics/salesperson-module';
import { employeesBySalesperson, resolveSalesperson } from '@/lib/hr/employees';
import { customerVis, MASK, maskName, requestFields, visibility } from '@/lib/fields';
import { performanceBills, performanceRows, requestPerformance } from '@/lib/performance-fields';
import { billPhoneLabel, dropColumns } from '@/lib/customer-fields';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * Purchase Cost (OS data visibility) on the CSV: Masked writes "Restricted" in the Purchase value column, Hidden drops it.
 */
function withCost(vis: ReturnType<typeof visibility>, headers: string[], rows: (string | number)[][], column = 'Purchase value'): [string[], (string | number)[][]] {
  const at = headers.indexOf(column);
  if (vis === 'visible' || at < 0) return [headers, rows];
  if (vis === 'hidden') return [headers.filter((_, i) => i !== at), rows.map((row) => row.filter((_, i) => i !== at))];
  return [headers, rows.map((row) => row.map((v, i) => (i === at ? MASK.restricted : v)))];
}

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof Response) return auth;
  if (!can(requestAccess(request), PAGES.hrPerformance, 'export')) return forbidden('You can view HR but not download from it.');
  const params = new URL(request.url).searchParams;
  const period = salesPeriod(Object.fromEntries(params));
  const who = params.get('emp') ? await resolveSalesperson(params.get('emp')!.toUpperCase()) : null;
  const stamp = `${period.from === '2000-01-01' ? 'all' : period.from}_to_${period.to}${period.store ? `_${period.store.replaceAll(',', '+')}` : ''}`;

  const fields = requestFields(request);
  const costVis = visibility(fields, 'purchaseCost');
  // Customer Name and Mobile Number (the phone note names only a bill-only number): Masked values, Hidden columns out.
  const cust = customerVis(fields);
  let csv: string;
  let name: string;
  if (who) {
    // CRM Performance: someone else's bills are their performance; Masked writes one "Restricted" row, Hidden none.
    const perfVis = requestPerformance(request).of(who.employee?.employeeCode, who.key);
    const { rows } = perfVis === 'visible' ? await salespersonBills(who.key, period, 0) : { rows: [] };
    const [headers, body] = withCost(costVis, ...performanceBills(perfVis,
      ['Date', 'Bill', 'Store', 'Customer ID', 'Customer', 'Customer phone note', 'New customer', 'Items', 'Qty', 'Amount', 'Discount', 'Purchase value'],
      rows.map((b) => [b.day, b.voucher?.split('@')[0] ?? '', b.storeName ?? '', b.customerCode ?? '',
        cust.name === 'visible' ? b.customerName ?? '' : maskName(b.customerName, cust.name) ?? '',
        cust.phone === 'visible' ? billOnlyPhoneLabel(b.customerPhone) ?? '' : billPhoneLabel(b.customerPhone, cust.phone) ?? '', b.firstBill && b.amount > 0 ? 'yes' : '',
        b.items, round(b.qty), round(b.amount), round(b.discount), b.cost === null ? '' : round(b.cost)]),
    ));
    csv = toCsv(...dropColumns(headers, body, [...(cust.name === 'hidden' ? ['Customer'] : []), ...(cust.phone === 'hidden' ? ['Customer phone note'] : [])]));
    name = `${who.employee?.employeeCode ?? 'salesperson'}-bills-${stamp}.csv`;
  } else {
    const [rows, ids] = await Promise.all([salespersonStats(period).then((r) => r ?? []), employeesBySalesperson()]);
    csv = toCsv(...withCost(costVis, ...performanceRows(requestPerformance(request), rows.map((r) => [ids.get(r.empCode)?.employeeCode, r.empCode]), 3,
      ['Employee ID', 'Name', 'Store', 'Bills', 'Sales before returns', 'Returns', 'Returned value', 'Net sales', 'Items', 'Discount', 'Sales with known cost', 'Purchase value',
        'Customers', 'Bills with customer', 'New customers', 'Came back', 'Walk-ins served', 'Shared walk-ins', 'Walk-ins converted',
        'Driver visits', 'Driver bills', 'Driver sales', 'Calls', 'Connected calls', 'Interested'],
      rows.map((r) => [ids.get(r.empCode)?.employeeCode ?? '', ids.get(r.empCode)?.fullName ?? r.name, r.storeName ?? r.storeCode ?? '', r.bills, round(r.grossSales), r.returns, round(r.returned), round(r.netSales), round(r.qty),
        round(r.discount), round(r.salesWithCost), round(r.cost), r.customers, r.billsWithCustomer, r.newCustomers, r.repeatCustomers, r.walkIns, r.walkInsShared, r.walkInsConverted,
        r.driverVisits, r.driverBills, round(r.driverSales), r.calls, r.connected, r.interested]),
    )));
    name = `salespeople-${stamp}.csv`;
  }
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"` } });
}
