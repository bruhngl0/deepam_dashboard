import { can, forbidden, PATHS, requestAccess, requestPage } from '@/lib/access';
import { requestUser } from '@/lib/fields';
import { DOCUMENT_TYPES, openDocumentFile } from '@/lib/partners/document-files';
import { getPartner } from '@/lib/partners/queries';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Opens one uploaded document (decrypted, in the browser); every opening is logged with who opened it. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await params;
  if (!can(requestAccess(req), requestPage(req, PATHS.partners), 'view')) return forbidden();
  if (!/^\d{1,9}$/.test(fileId)) return new Response('Not found', { status: 404 });
  let key: string;
  try { key = decodeURIComponent(id); } catch { return new Response('Not found', { status: 404 }); }
  const partner = await getPartner(key);
  if (!partner) return new Response('Not found', { status: 404 });
  const file = await openDocumentFile(partner.id, Number(fileId), requestUser(req));
  if (!file) return new Response('Not found', { status: 404 });
  const ext = DOCUMENT_TYPES[file.contentType] ?? 'bin';
  const name = file.fileName.toLowerCase().endsWith(`.${ext}`) || (ext === 'jpg' && /\.jpe?g$/i.test(file.fileName)) ? file.fileName : `${file.fileName}.${ext}`;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_');
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      'Content-Type': file.contentType,
      'Content-Length': String(file.bytes.length),
      'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
