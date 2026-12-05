/**
 * Ananta Partners legal document files (5 Dec 2026): uploaded on the partner's page, kept in the CRM database
 * encrypted with AES-256-GCM under PARTNER_DOCS_KEY (so the nightly database backup carries them, and a copy of the
 * database alone does not open them). Uploading a file marks that document received. Server-only.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { PARTNER_DOCUMENTS } from './constants';
import { PartnerError, rowsOf } from './store';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
export const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

function key(): Buffer {
  const secret = process.env.PARTNER_DOCS_KEY;
  if (!secret || secret.length < 32) throw new PartnerError('Document storage is not set up (PARTNER_DOCS_KEY)');
  return createHash('sha256').update(`partner-docs:${secret}`).digest();
}

export function seal(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function unseal(sealed: Buffer): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key(), sealed.subarray(0, 12));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

/** The file's real type from its first bytes (the browser's word for it is not trusted). */
export function sniffType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** A file name safe to keep and show: no paths, no control characters, at most 120 characters. */
export const cleanFileName = (name: string) =>
  (name.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'document';

export type DocumentFile = { id: number; kind: string; fileName: string; contentType: string; sizeBytes: number; uploadedBy: string | null; uploadedAt: string };

/** The latest file of each kind for a partner, and how many earlier ones there are. */
export async function latestDocumentFiles(partnerId: number): Promise<Record<string, DocumentFile & { earlier: number }>> {
  const rows = rowsOf<Record<string, unknown>>(await db.execute(sql`
    SELECT DISTINCT ON (kind) id, kind, file_name, content_type, size_bytes, uploaded_by, uploaded_at,
      count(*) OVER (PARTITION BY kind) - 1 AS earlier
    FROM partner_document_files WHERE partner_id = ${partnerId}
    ORDER BY kind, uploaded_at DESC, id DESC`));
  const out: Record<string, DocumentFile & { earlier: number }> = {};
  for (const r of rows) {
    out[String(r.kind)] = {
      id: Number(r.id), kind: String(r.kind), fileName: String(r.file_name), contentType: String(r.content_type),
      sizeBytes: Number(r.size_bytes), uploadedBy: (r.uploaded_by as string | null) ?? null,
      uploadedAt: r.uploaded_at instanceof Date ? r.uploaded_at.toISOString() : String(r.uploaded_at), earlier: Number(r.earlier),
    };
  }
  return out;
}

/** Stores an uploaded file and marks that document received (today, unless it already was). */
export async function saveDocumentFile(partnerId: number, kind: string, file: { name: string; bytes: Buffer }, uploadedBy: string | null): Promise<string> {
  const doc = PARTNER_DOCUMENTS.find((d) => d.key === kind);
  if (!doc) throw new PartnerError('Choose which document this is');
  if (!file.bytes.length) throw new PartnerError('Choose a file to upload');
  if (file.bytes.length > MAX_DOCUMENT_BYTES) throw new PartnerError('The file is over 10 MB');
  const type = sniffType(file.bytes);
  if (!type) throw new PartnerError('Upload a PDF, JPG, PNG or WebP file');
  const sealed = seal(file.bytes);
  const today = todayIst();
  await db.transaction(async (t) => {
    const [p] = rowsOf<{ id: number }>(await t.execute(sql`SELECT id FROM partners WHERE id = ${partnerId} FOR UPDATE`));
    if (!p) throw new PartnerError('Unknown partner');
    await t.execute(sql`
      INSERT INTO partner_document_files (partner_id, kind, file_name, content_type, size_bytes, data, uploaded_by)
      VALUES (${partnerId}, ${kind}, ${cleanFileName(file.name)}, ${type}, ${file.bytes.length}, ${sealed}, ${uploadedBy})`);
    await t.execute(sql`
      UPDATE partners SET documents = documents || jsonb_build_object(${kind}::text, COALESCE(documents ->> ${kind}::text, ${today}::text)), updated_at = now()
      WHERE id = ${partnerId}`);
  });
  return `${doc.label} uploaded`;
}

/** A file to show (decrypted), logging who opened it; null when it is not that partner's. */
export async function openDocumentFile(partnerId: number, fileId: number, viewedBy: string | null) {
  const [r] = rowsOf<{ file_name: string; content_type: string; data: Buffer }>(await db.execute(sql`
    SELECT file_name, content_type, data FROM partner_document_files WHERE id = ${fileId} AND partner_id = ${partnerId}`));
  if (!r) return null;
  const bytes = unseal(Buffer.from(r.data));
  await db.execute(sql`INSERT INTO partner_document_views (file_id, viewed_by) VALUES (${fileId}, ${viewedBy})`);
  return { fileName: r.file_name, contentType: r.content_type, bytes };
}
