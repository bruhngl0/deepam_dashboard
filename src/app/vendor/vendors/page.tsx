import { VendorMasterDirectory } from '@/components/vendor-master-directory';
import { requireUser } from '@/lib/auth';
import { getVendorWorkspaceRows, vendorScope } from '@/lib/queries/vendor-workspace';
import { currentFields } from '@/lib/fields';
import { vendorRowsFor } from '@/lib/vendor-fields';

export const dynamic = 'force-dynamic';

export default async function VendorMasterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { rows, restricted } = vendorRowsFor(await getVendorWorkspaceRows(vendorScope(await searchParams)), await currentFields());
  return <VendorMasterDirectory vendors={rows} {...(restricted.outstanding ? { outstanding: restricted.outstanding } : {})} />;
}
