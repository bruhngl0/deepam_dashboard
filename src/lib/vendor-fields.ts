/**
 * Vendor rows as one person may see them (Hemparshwa OS data visibility): Profit Margin (marginPct) and Vendor
 * Outstanding (outstanding, overdue) are nulled on the server when they are not Visible, so the figures never reach
 * the browser; `restricted` says which and how, for the page to show ••% / ₹ •••• (Masked) or leave them out (Hidden).
 * With no rules the rows come back untouched.
 */

import { visibility, type Fields } from '@/lib/fields';
import type { VendorWorkspaceRow } from '@/lib/queries/vendor-workspace';

type Limited = 'masked' | 'hidden';
export type VendorRowShown = Omit<VendorWorkspaceRow, 'marginPct' | 'outstanding' | 'overdue'> & {
  marginPct: number | null;
  outstanding: number | null;
  overdue: number | null;
};
export type VendorRestrictions = { margin?: Limited; outstanding?: Limited };

export function vendorRowsFor(rows: VendorWorkspaceRow[], fields: Fields): { rows: VendorRowShown[]; restricted: VendorRestrictions } {
  const margin = visibility(fields, 'profitMargin');
  const outstanding = visibility(fields, 'vendorOutstanding');
  if (margin === 'visible' && outstanding === 'visible') return { rows, restricted: {} };
  const restricted: VendorRestrictions = {
    ...(margin !== 'visible' ? { margin } : {}),
    ...(outstanding !== 'visible' ? { outstanding } : {}),
  };
  return {
    rows: rows.map((r) => ({
      ...r,
      ...(margin !== 'visible' ? { marginPct: null } : {}),
      ...(outstanding !== 'visible' ? { outstanding: null, overdue: null } : {}),
    })),
    restricted,
  };
}
