import { revalidatePath } from 'next/cache';
import { can, PATHS, requestAccess, requestPage } from '@/lib/access';
import { withBase } from '@/lib/base-path';
import { requestUser } from '@/lib/fields';
import { MAX_DOCUMENT_BYTES, saveDocumentFile } from '@/lib/partners/document-files';
import { getPartner } from '@/lib/partners/queries';
import { PartnerError } from '@/lib/partners/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const back = (code: string, key: 'notice' | 'error', message: string) =>
  new Response(null, { status: 303, headers: { Location: withBase(`/partners/${encodeURIComponent(code)}?${key}=${encodeURIComponent(message)}`), 'Cache-Control': 'no-store' } });

/** Upload one legal document for a partner (form fields `kind` and `file`); back to the partner's page. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let key: string;
  try { key = decodeURIComponent(id); } catch { return new Response('Not found', { status: 404 }); }
  const partner = await getPartner(key);
  if (!partner) return new Response('Not found', { status: 404 });
  const code = partner.code ?? String(partner.id);
  if (!can(requestAccess(req), requestPage(req, PATHS.partners), 'edit')) return back(code, 'error', 'You can view partners but not change them.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_DOCUMENT_BYTES + 64 * 1024) return back(code, 'error', 'The file is over 10 MB');
  let form: FormData;
  try { form = await req.formData(); } catch { return back(code, 'error', 'The upload did not arrive. Try again.'); }
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return back(code, 'error', 'Choose a file to upload');
  try {
    const notice = await saveDocumentFile(partner.id, String(form.get('kind') ?? ''), { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) }, requestUser(req));
    revalidatePath('/partners', 'layout');
    return back(code, 'notice', notice);
  } catch (e) {
    if (e instanceof PartnerError) return back(code, 'error', e.message);
    throw e;
  }
}
