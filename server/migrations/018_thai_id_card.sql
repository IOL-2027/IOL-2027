-- 30 Nov 2026 (the professor): Thai nationals may give their Thai ID card instead of a passport, as some have none.
-- The card's name and number go in the passport name and number columns; this says which document they come from.
ALTER TABLE members ADD COLUMN IF NOT EXISTS id_document text NOT NULL DEFAULT 'passport';
DO $$ BEGIN
  ALTER TABLE members ADD CONSTRAINT members_id_document_check CHECK (id_document IN ('passport', 'thai_id'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
