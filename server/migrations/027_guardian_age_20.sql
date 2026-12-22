-- The stored guardian consent policy still said 18; the age is 20 under Thai law (IOL Board, 21 Dec 2026). The policy
-- is not used to decide anything (the consent forms are chosen by age 20 in consent-pdf.js), so this only keeps the
-- record in line.
UPDATE settings SET value = jsonb_set(value, '{ageThreshold}', '20'::jsonb), updated_at = now()
WHERE key = 'guardianConsent' AND value->>'ageThreshold' = '18';
