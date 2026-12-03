/**
 * What the browser gets for one phone (data visibility phase D2b): with Mobile Visible, the number and the
 * plain tel: / wa.me links exactly as before; otherwise the masked number (or none) and links through /api/call.
 * Server-only (it seals the number).
 */

import { maskPhone, type Visibility } from '@/lib/fields';
import { phoneRef } from '@/lib/phone-ref';

export type PhoneShown = { shown: string | null; ref: string | null };

/** The masked number and a sealed reference for Call (null fields when Visible: use the number itself). */
export function phoneShown(phone: string | null | undefined, vis: Visibility, kind: string, id: string | number): PhoneShown {
  return { shown: maskPhone(phone, vis), ref: vis === 'visible' ? null : phoneRef(phone, kind, id) };
}

export { callHref } from '@/lib/call-href';
