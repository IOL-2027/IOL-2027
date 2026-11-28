-- 29 Nov 2026: "Since your last visit" in the portal. When the registration's own account last opened the portal, so the
-- emails sent since (payment confirmed, proof returned, badges, pickup, reminders) can be shown on its next visit.
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS emails_seen_at timestamptz;
CREATE INDEX IF NOT EXISTS email_deliveries_delegation_idx ON email_deliveries (delegation_id, created_at DESC);
