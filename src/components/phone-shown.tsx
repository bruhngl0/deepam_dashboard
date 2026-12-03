/**
 * A customer's number when this person may not see it (data visibility phase D2b): the masked number the server
 * gave (or nothing, when Hidden) and a Call link through /api/call, which opens the sealed reference at click time
 * and logs the call. No hooks: usable from server and client components alike.
 */

import { callHref } from '@/lib/call-href';

export function PhoneShown({ shown, phoneRef, className }: { shown: string | null | undefined; phoneRef?: string | null; className?: string }) {
  if (!shown && !phoneRef) return null;
  return (
    <span className={className}>
      {shown}
      {phoneRef && (
        <a href={callHref(phoneRef)} className={`${shown ? 'ml-1.5 ' : ''}font-medium text-accent hover:underline`}>
          Call
        </a>
      )}
    </span>
  );
}
