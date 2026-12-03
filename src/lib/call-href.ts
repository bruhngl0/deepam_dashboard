/** The Call / WhatsApp link for a sealed phone reference (lib/phone-ref.ts); safe in client components. */

import { withBase } from '@/lib/base-path';

export const callHref = (ref: string, via: 'tel' | 'whatsapp' = 'tel', text?: string) =>
  withBase(`/api/call?${new URLSearchParams({ ref, ...(via === 'whatsapp' ? { via } : {}), ...(text ? { text } : {}) })}`);
