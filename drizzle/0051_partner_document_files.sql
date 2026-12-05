-- Ananta Partners legal documents, uploaded on the partner's page (5 Dec 2026). Each file is kept encrypted
-- (AES-256-GCM, key PARTNER_DOCS_KEY, src/lib/partners/document-files.ts); a new upload of a kind replaces the shown
-- one but the older ones are kept. Who opened which file is logged.
CREATE TABLE IF NOT EXISTS partner_document_files (
  id serial PRIMARY KEY,
  partner_id integer NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  kind text NOT NULL,
  file_name text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  data bytea NOT NULL,
  uploaded_by text,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS partner_document_files_partner_idx ON partner_document_files (partner_id, kind, uploaded_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS partner_document_views (
  id serial PRIMARY KEY,
  file_id integer NOT NULL REFERENCES partner_document_files(id) ON DELETE CASCADE,
  viewed_by text,
  viewed_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS partner_document_views_file_idx ON partner_document_views (file_id, viewed_at DESC);
