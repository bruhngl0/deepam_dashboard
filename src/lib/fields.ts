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

// ── Who is asking (set by the proxy from the OS grant; server-only, any client copy is removed) ──
export const USER_HEADER = 'x-hem-user';

/** The OS user id of the person behind this request (e.g. "U-DBYA0011"), or null (password, admin, desk login). */
export async function currentUser(): Promise<string | null> {
  const { headers } = await import('next/headers');
  return (await headers()).get(USER_HEADER) || null;
}
export const requestUser = (req: Request): string | null => req.headers.get(USER_HEADER) || null;

/** The Employee ID in an OS user id ("U-DBYA0011" → "DBYA0011"), or null when it is not one. */
export function employeeCodeOf(sub: string | null | undefined): string | null {
  const code = String(sub ?? '').trim().toUpperCase().replace(/^U-/, '');
  // Loose on purpose: some Employee IDs have no digits (Yug is DBYAYJ).
  return /^[A-Z][A-Z0-9]{2,19}$/.test(code) ? code : null;
}

// ── Customer fields (phase D2b): the same masks as Hemparshwa OS (lib/registry maskValue) ──

/** A mobile number as shown: itself, 98•••••210 (Masked), or null (Hidden). Empty stays empty. */
export function maskPhone(value: string | null | undefined, vis: Visibility): string | null {
  if (value === null || value === undefined || value === '') return vis === 'hidden' ? null : value ?? null;
  if (vis === 'visible') return value;
  if (vis === 'hidden') return null;
  const d = String(value).replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return d.length >= 6 ? `${d.slice(0, 2)}${'•'.repeat(d.length - 5)}${d.slice(-3)}` : '•••••';
}

/** An email as shown: itself, a•••@example.com (Masked), or null (Hidden). */
export function maskEmail(value: string | null | undefined, vis: Visibility): string | null {
  if (value === null || value === undefined || value === '') return vis === 'hidden' ? null : value ?? null;
  if (vis === 'visible') return value;
  if (vis === 'hidden') return null;
  const s = String(value).trim();
  const at = s.lastIndexOf('@');
  return at > 0 ? `${s[0]}•••${s.slice(at)}` : '•••';
}

/** A customer's name as shown: itself, first name and last initial (Masked), or null (Hidden). */
export function maskName(value: string | null | undefined, vis: Visibility): string | null {
  if (value === null || value === undefined || value === '') return vis === 'hidden' ? null : value ?? null;
  if (vis === 'visible') return value;
  if (vis === 'hidden') return null;
  const parts = String(value).trim().split(/\s+/).filter(Boolean);
  const shown = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0] ?? '';
  // Some names on record are a phone number ("9876543210", "Ravi 98765 43210"): never show those digits.
  return shown.replace(/\d[\d\s-]{3,}\d/g, (run) => maskPhone(run, 'masked') ?? '•••••');
}

// A mobile number typed inside free text ("9876543210 this is her WhatsApp", "+91 98765 43210").
const PHONE_IN_TEXT = /(?<!\d)(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}(?!\d)/g;
/** Free text (a note) as shown: any mobile number in it masked (Masked) or blanked (Hidden); itself when Visible. */
export function maskPhonesInText(value: string, vis: Visibility): string {
  if (vis === 'visible' || !value) return value;
  return value.replace(PHONE_IN_TEXT, (run) => (vis === 'hidden' ? '•••' : maskPhone(run.replace(/^\+?91[\s-]?(?=\d)/, ''), 'masked') ?? '•••'));
}

/** The four customer fields at once. */
export type CustomerVis = { name: Visibility; phone: Visibility; email: Visibility; history: Visibility };
export const customerVis = (fields: Fields): CustomerVis => ({
  name: visibility(fields, 'customerName'), phone: visibility(fields, 'mobileNumber'),
  email: visibility(fields, 'emailAddress'), history: visibility(fields, 'purchaseHistory'),
});
export const allVisible = (v: CustomerVis) => v.name === 'visible' && v.phone === 'visible' && v.email === 'visible' && v.history === 'visible';

/**
 * Phone search when the number is not Visible: only a full number is looked up (matched on the server against the
 * real phone); anything shorter is not a phone search at all, so numbers cannot be fished out digit by digit.
 * Returns the 10-digit national number to match exactly, or null (do not search phones).
 */
export function fullPhoneQuery(q: string | null | undefined): string | null {
  const d = String(q ?? '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
