-- Search (⌘K): trigram indexes, so "Prianka" finds Priyanka and part of an
-- admission or receipt number finds the record without reading every row.
--
-- pg_trgm ships with Postgres (Supabase included). It goes in the schema the
-- app uses, so its operators resolve with the app's search_path. If it was
-- already enabled in another schema (Supabase's dashboard uses "extensions"),
-- the indexes below fail here, at deploy, rather than search failing later.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "students_name_trgm_idx" ON "students" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "students_admissionNumber_trgm_idx" ON "students" USING GIN ("admissionNumber" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "teachers_name_trgm_idx" ON "teachers" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "staff_name_trgm_idx" ON "staff" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "payment_transactions_receiptNo_trgm_idx" ON "payment_transactions" USING GIN ("receiptNo" gin_trgm_ops);
