/**
 * CRM Performance (Hemparshwa OS data visibility, field key `performance`): a salesperson's sales, bills, walk-ins,
 * conversion, calls and the like. A person always sees their own; the rule narrows everyone else's: Masked shows
 * "Restricted" in place of each figure (and nothing is sorted or ranked by them), Hidden leaves them out. Store and
 * company totals stay. With no rule everything is Visible and the pages are as before.
 *
 * "Own" is the signed-in OS person's employee code (lib/fields.ts currentUser → employeeCodeOf), matched against the
 * employee code (or the analytics salesperson key) of the person a figure belongs to. Without an OS person (module
 * password, admin) there is no rule either, so nothing changes for them.
 */

import { currentFields, currentUser, employeeCodeOf, MASK, requestFields, requestUser, visibility, type Fields, type Visibility } from '@/lib/fields';

export const PERFORMANCE = 'performance';

export type Performance = {
  /** The rule for other people's figures. */
  vis: Visibility;
  /** The viewer's employee code, when known. */
  me: string | null;
  /** How the figures of the person with any of these ids (employee code, salesperson key) show to the viewer. */
  of: (...ids: (string | null | undefined)[]) => Visibility;
  /** Whether those figures are the viewer's own. */
  own: (...ids: (string | null | undefined)[]) => boolean;
};

export function performanceFrom(fields: Fields, user: string | null): Performance {
  const vis = visibility(fields, PERFORMANCE);
  const me = employeeCodeOf(user);
  const own = (...ids: (string | null | undefined)[]) => !!me && ids.some((id) => !!id && id.toUpperCase() === me);
  return { vis, me, own, of: (...ids) => (vis === 'visible' || own(...ids) ? 'visible' : vis) };
}

/** This request's Performance rule (pages, server actions). */
export async function currentPerformance(): Promise<Performance> {
  const [fields, user] = await Promise.all([currentFields(), currentUser()]);
  return performanceFrom(fields, user);
}

/** A route handler's Performance rule. */
export const requestPerformance = (req: Request): Performance => performanceFrom(requestFields(req), requestUser(req));

/**
 * Whether a column of per-person figures stays: always, unless Hidden and none of the rows is the viewer's own (then
 * every cell in it would be left out).
 */
export const keepsColumns = (p: Performance, rows: { ids: (string | null | undefined)[] }[]) => p.vis !== 'hidden' || rows.some((r) => p.own(...r.ids));

type Cell = string | number;

/**
 * A CSV of one row per person: from column `from` on, each row's figures as that person's Performance shows (the
 * values, "Restricted", or empty when Hidden); the figure columns are dropped when every one of them is left out.
 * `ids[i]` names row i's person. Unchanged when the rule is Visible.
 */
export function performanceRows(p: Performance, ids: (string | null | undefined)[][], from: number, headers: string[], rows: Cell[][]): [string[], Cell[][]] {
  if (p.vis === 'visible') return [headers, rows];
  if (!keepsColumns(p, ids.map((i) => ({ ids: i })))) return [headers.slice(0, from), rows.map((r) => r.slice(0, from))];
  return [headers, rows.map((r, i) => {
    const vis = p.of(...(ids[i] ?? []));
    return vis === 'visible' ? r : r.map((v, j) => (j < from ? v : vis === 'masked' ? MASK.restricted : ''));
  })];
}

/** One person's bills as a CSV: as they are (Visible), one row of "Restricted" (Masked), or none (Hidden). */
export function performanceBills(vis: Visibility, headers: string[], rows: Cell[][]): [string[], Cell[][]] {
  if (vis === 'visible') return [headers, rows];
  return [headers, vis === 'masked' ? [headers.map(() => MASK.restricted)] : []];
}
