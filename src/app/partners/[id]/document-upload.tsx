'use client';

import { useRef, useState } from 'react';

/** "Upload" / "Replace" for one legal document: choosing a file sends it at once (to ./documents). */
export function DocumentUpload({ action, kind, label, accept, replace, className }: {
  action: string; kind: string; label: string; accept: string; replace: boolean; className: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [sending, setSending] = useState(false);
  return (
    <form ref={form} action={action} method="post" encType="multipart/form-data" className="shrink-0">
      <input type="hidden" name="kind" value={kind} />
      <label className={`${className} cursor-pointer px-2.5 py-1 text-xs ${sending ? 'pointer-events-none opacity-50' : ''}`} aria-label={`${replace ? 'Replace' : 'Upload'} ${label}`}>
        {sending ? 'Uploading…' : replace ? 'Replace' : 'Upload'}
        <input type="file" name="file" accept={accept} className="sr-only" disabled={sending}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            if (!f) return;
            if (f.size > 10 * 1024 * 1024) { alert('The file is over 10 MB.'); e.currentTarget.value = ''; return; }
            setSending(true);
            form.current?.submit();
          }} />
      </label>
    </form>
  );
}
