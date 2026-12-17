-- Emergency contact as two fields, the name and the phone (meeting of 17 Dec 2026). The old field held both, usually
-- "Name, +66 81 234 5678": a phone number at its end moves to the new column, and the rest stays as the name. Anything
-- else stays as it is, and the phone shows as still needed.
ALTER TABLE members ADD COLUMN IF NOT EXISTS emergency_contact_phone text;

UPDATE members
SET emergency_contact_phone = trim(substring(emergency_contact from '(\(?\+?[0-9][0-9 ().-]{5,}[0-9]\)?)\s*$')),
    emergency_contact = nullif(trim(regexp_replace(emergency_contact, '[\s,;:/–—-]*\(?\+?[0-9][0-9 ().-]{5,}[0-9]\)?\s*$', '')), ''),
    updated_at = now()
WHERE emergency_contact_phone IS NULL
  AND emergency_contact ~ '\(?\+?[0-9][0-9 ().-]{5,}[0-9]\)?\s*$';
