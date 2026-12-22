-- Phone numbers are stored in one format, E.164 ("+66812345678"), since 22 Dec 2026 (server/phone.js). Numbers saved
-- before with their country code lose their spaces, dashes and brackets; one saved without a country code stays as it
-- was typed, for the person to correct. Safe to run more than once.
UPDATE members SET mobile_whatsapp = '+' || regexp_replace(mobile_whatsapp, '\D', '', 'g')
WHERE mobile_whatsapp ~ '^\s*\+' AND mobile_whatsapp !~ '\(0\)' AND mobile_whatsapp <> '+' || regexp_replace(mobile_whatsapp, '\D', '', 'g');
UPDATE delegations SET mobile_whatsapp = '+' || regexp_replace(mobile_whatsapp, '\D', '', 'g')
WHERE mobile_whatsapp ~ '^\s*\+' AND mobile_whatsapp !~ '\(0\)' AND mobile_whatsapp <> '+' || regexp_replace(mobile_whatsapp, '\D', '', 'g');
