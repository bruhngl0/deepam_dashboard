import { VendorCustomerInsights } from '@/components/vendor-customer-insights';
import { requireUser } from '@/lib/auth';
import { getVendorCustomerInsights, vendorScope } from '@/lib/queries/vendor-workspace';
import { currentFields } from '@/lib/fields';
import { vendorInsightRowsFor } from '@/lib/customer-fields';
export const dynamic = 'force-dynamic';
export default async function VendorCustomerInsightsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const rows = await getVendorCustomerInsights(vendorScope(await searchParams));
  // Customer Name and Mobile Number (OS data visibility): masked here on the server, with Call for a hidden number.
  const shown = vendorInsightRowsFor(rows, await currentFields());
  return shown.restricted ? <VendorCustomerInsights rows={shown.rows} restricted={shown.restricted} /> : <VendorCustomerInsights rows={rows} />;
}
