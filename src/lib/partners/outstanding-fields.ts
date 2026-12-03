/**
 * Partners: Vendor Outstanding (Hemparshwa OS data visibility, field key `vendorOutstanding`) is what is still owed to
 * partners: commission validated and not paid, unpaid bonus, each statement's net payable and the balances carried
 * (opening, closing, outstanding). Masked shows ₹ ••••, Hidden leaves the amount out; earnings, paid amounts and
 * sales stay. With no rule every amount shows as before.
 */

import { currentFields, MASK, requestFields, visibility, type Visibility } from '@/lib/fields';

export const VENDOR_OUTSTANDING = 'vendorOutstanding';

export type Owed = {
  vis: Visibility;
  /** The formatted amount (Visible), ₹ •••• (Masked) or null (Hidden: leave it out). */
  show: (formatted: string) => string | null;
};

export function owedFrom(vis: Visibility): Owed {
  return { vis, show: (formatted) => (vis === 'visible' ? formatted : vis === 'masked' ? MASK.money : null) };
}

export const currentOwed = async (): Promise<Owed> => owedFrom(visibility(await currentFields(), VENDOR_OUTSTANDING));
export const requestOwed = (req: Request): Owed => owedFrom(visibility(requestFields(req), VENDOR_OUTSTANDING));

/**
 * The payout CSV: the Commission of each line not yet paid is owed. Masked writes "Restricted" there; Hidden drops the
 * Commission column (a blank would read as nothing owed). Unchanged when Visible.
 */
export function payoutCsv<T>(vis: Visibility, headers: string[], rows: T[][], paid: (i: number) => boolean): [string[], (T | string)[][]] {
  const at = headers.indexOf('Commission');
  if (vis === 'visible' || at < 0) return [headers, rows];
  if (vis === 'hidden') return [headers.filter((_, i) => i !== at), rows.map((r) => r.filter((_, i) => i !== at))];
  return [headers, rows.map((r, i) => (paid(i) ? r : r.map((v, j) => (j === at ? MASK.restricted : v))))];
}
