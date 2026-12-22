-- The staff test accounts move from @iol2027.test to @iol2027.web.app (22 Dec 2026), so the organisers' test
-- sign-ins read as the event's own domain. iol2027.web.app has no mailboxes; email.js skips it like .test.
-- Only the eight seeded staff accounts change, and only where the new address is still free.
UPDATE accounts a
   SET email = split_part(a.email, '@', 1) || '@iol2027.web.app', updated_at = now()
 WHERE a.email IN ('admin@iol2027.test', 'finance@iol2027.test', 'checkin@iol2027.test', 'welfare@iol2027.test',
                   'content@iol2027.test', 'viewer@iol2027.test', 'superadmin@iol2027.test', 'jurycoord@iol2027.test')
   AND NOT EXISTS (SELECT 1 FROM accounts b WHERE b.email = split_part(a.email, '@', 1) || '@iol2027.web.app');
