-- The organising team's shared accounts sign in with a username, such as "finance" (1 Jan 2027). Until now they had an
-- address at the website's own name, which looked like a mailbox and was not one. An account still needs an address, so
-- theirs becomes one that can never exist (.invalid, RFC 2606). The longer names used before still sign in
-- (signInAddress in server/auth.js).
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS username text;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_username_lower_idx ON accounts (lower(username)) WHERE username IS NOT NULL;
UPDATE accounts
   SET username = split_part(lower(email), '@', 1), email = split_part(lower(email), '@', 1) || '@staff.iol2027.invalid', updated_at = now()
 WHERE username IS NULL AND role NOT IN ('team_leader', 'participant') AND lower(email) LIKE '%@iol2027.web.app';
