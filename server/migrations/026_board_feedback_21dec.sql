-- The IOL Board's feedback on the registration forms (21 Dec 2026). Safe to run more than once.

-- Contestants: whether they have accessibility requirements for the individual or team contests (as asked in RegSy),
-- and what those are. Null until answered.
ALTER TABLE members ADD COLUMN IF NOT EXISTS contest_access_needs boolean;
ALTER TABLE members ADD COLUMN IF NOT EXISTS contest_access_notes text;

-- An account for the Jury coordinator: the registered countries, their contest languages and contest accessibility
-- requirements, and nothing else.
ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_role_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_role_check CHECK (role IN (
  'team_leader', 'participant', 'registration_admin', 'finance_admin', 'checkin_staff',
  'welfare_staff', 'content_editor', 'viewer', 'super_admin', 'jury_coordinator'
));

-- Notices saved in the back office with the old wording: the airport transfers have their days (21 and 28 July), shown
-- beside this text, and the protocol is sent by email, since people do not come back to the portal after registering.
UPDATE settings
SET value = jsonb_set(value, '{pickup}', to_jsonb('At several times through each day. We will email you the exact times once the transport plan is ready.'::text)),
    updated_at = now()
WHERE key = 'event' AND value->>'pickup' = 'Times to be confirmed. We will add them here once the transport plan is ready.';

UPDATE settings
SET value = jsonb_set(value, '{dressCode}', to_jsonb(replace(value->>'dressCode', 'will be published here before registration opens.', 'will be sent to you by email.'))),
    updated_at = now()
WHERE key = 'event' AND value->>'dressCode' LIKE '%will be published here before registration opens.%';

-- Contest languages now come from the IOL 2026 working languages list (IOL Board, 21 Dec 2026), which writes these two
-- in lower case. Other languages chosen from the old list stay as they are, and show as a choice of their own.
UPDATE teams SET contest_language = 'Chinese (simplified)', updated_at = now() WHERE contest_language = 'Chinese (Simplified)';
UPDATE teams SET contest_language = 'Chinese (traditional)', updated_at = now() WHERE contest_language = 'Chinese (Traditional)';
UPDATE members SET exam_language = 'Chinese (simplified)', updated_at = now() WHERE exam_language = 'Chinese (Simplified)';
UPDATE members SET exam_language = 'Chinese (traditional)', updated_at = now() WHERE exam_language = 'Chinese (Traditional)';
