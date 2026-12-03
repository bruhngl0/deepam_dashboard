/**
 * Data visibility (Hemparshwa OS Auth Control phase D): how sensitive fields show to the person behind a request.
 *
 * Hemparshwa OS's session answer carries `fields` (field key → "visible" | "masked" | "hidden"). For someone signed in
 * from their OS session the keys that are not Visible ride in the signed OS grant cookie (lib/site-gate.ts), and the
 * proxy hands them to the app in FIELDS_HEADER after removing any copy the browser sent. No header, or a key missing
 * from it, means Visible: module passwords, admins and an older OS see everything, as before.
 *
 * Read them with currentFields() (pages, server actions) or requestFields(req) (route handlers); mask on the server,
 * before anything reaches a client component.
 */

export const FIELDS_HEADER = 'x-hem-fields';

export type Visibility = 'visible' | 'masked' | 'hidden';
/** Field key → visibility, only those that are not Visible. */
export type Fields = Record<string, Exclude<Visibility, 'visible'>>;

/** Only Masked and Hidden keys; anything unreadable is left out (Visible). */
export function fieldsFrom(value: unknown): Fields {
  const out: Fields = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (/^[a-zA-Z]{1,40}$/.test(key) && (v === 'masked' || v === 'hidden')) out[key] = v;
  }
  return out;
}

export function parseFields(header: string | null | undefined): Fields {
  if (!header) return {};
  try {
    return fieldsFrom(JSON.parse(header));
  } catch {
    return {};
  }
}

export const visibility = (fields: Fields, key: string): Visibility => fields[key] ?? 'visible';
export const sees = (fields: Fields, key: string) => visibility(fields, key) === 'visible';

/** This request's data visibility. Reads the header the proxy set. */
export async function currentFields(): Promise<Fields> {
  const { headers } = await import('next/headers');
  return parseFields((await headers()).get(FIELDS_HEADER));
}

/** A route handler's data visibility, from its Request. */
export const requestFields = (req: Request): Fields => parseFields(req.headers.get(FIELDS_HEADER));

/** What a Masked value shows instead: money ₹ ••••, a percentage ••%, anything else "Restricted". */
export const MASK = { money: '₹ ••••', percent: '••%', restricted: 'Restricted' } as const;

/** A shown value: the formatted value (Visible), the mask (Masked), or null (Hidden: leave it out). */
export function shown(vis: Visibility, formatted: string, mask: string = MASK.restricted): string | null {
  return vis === 'visible' ? formatted : vis === 'masked' ? mask : null;
}

/**
 * The signed-in OS person (their OS user id, e.g. "U-DBYA0011"), set by the proxy for a request admitted through the
 * OS grant; any copy the browser sent is removed. Null when not signed in from an OS session that is limited.
 */
export const USER_HEADER = 'x-hem-user';

/** This request's OS person (pages, server actions). */
export async function currentUser(): Promise<string | null> {
  const { headers } = await import('next/headers');
  return (await headers()).get(USER_HEADER) || null;
}

/** A route handler's OS person, from its Request. */
export const requestUser = (req: Request): string | null => req.headers.get(USER_HEADER) || null;

/** The employee code in an OS user id: "U-DBYA0011" → "DBYA0011"; null when it does not look like one. */
export function employeeCodeOf(sub: string | null | undefined): string | null {
  const code = (sub ?? '').trim().replace(/^U-/i, '').toUpperCase();
  return /^[A-Z][A-Z0-9]{2,19}$/.test(code) ? code : null;
}
