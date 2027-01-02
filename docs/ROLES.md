# Roles and test accounts

Every signed-in user has exactly one role. Permissions follow least privilege: a role sees only the data its job needs, which matters because most participants are minors and the system holds passport and health data (PDPA).

The source requirements list Guest, Team Leader and Admin, and later Super Admin, Registration admin, Finance admin, Check-in admin and Viewer. The roles below split "Admin" further so that sensitive data stays with the people who need it.

## Roles

| Role (code) | Who | What they can do | What they cannot see |
| --- | --- | --- | --- |
| **Guest** (no account) | Public visitors | Read the public website | Anything behind login |
| **Team Leader** (`team_leader`) | One per country, created with that country's invite code. A jury member or volunteer who registers themselves has the same role, over their own registration only | Manage **their own** delegation: team counts, payment details and proof, teams, people, travel, submission | Any other country's data; staff tools |
| **Participant** (`participant`) | Contestants and observers, invited by their Team Leader (planned) | See their own record, badge and invitation letter status | Other people's records, including their teammates' sensitive fields |
| **Registration admin** (`registration_admin`) | Registration team | View and edit every delegation, issue and print badges (including for staff, guides, volunteers and guests), read the email log and send failed emails again, manage invite codes; keep the website's Jury and Volunteers pages, with the photos people uploaded for them. Gets the daily summary email (as do super admins) | Payment approval (Finance only) |
| **Finance admin** (`finance_admin`) | Finance team | Payment review queue, approve or reject proofs, see amounts and contacts | Passport numbers, health and food notes |
| **Check-in staff** (`checkin_staff`) | Event-week desk volunteers | Scan badges and search people by name | Passport numbers, health notes, payment data |
| **Welfare staff** (`welfare_staff`) | Welfare, food and medical team | Read food, medical and accessibility data, and the phones, for everyone; see the countries, and the flights with their pickup times | Passport numbers, payment amounts and proofs; cannot edit registrations |
| **Content editor** (`content_editor`) | PR and web content | The website's homepage slides, its gallery (photos, YouTube videos, sorted into the day and venue albums), and its Jury and Volunteers pages (1 Jan 2027): the people shown and the pages' text. To add people there, they see the name and photo of the jury members and volunteers who uploaded one and consented; the registration exports | All other participant data |
| **Viewer** (`viewer`) | Committee members who need numbers | Read-only: the totals, which registrations are not submitted yet and what each still needs, and the flights with the names of the people on them | Passports, dates of birth, food and health notes, phones, payment amounts and proofs |
| **Jury coordinator** (`jury_coordinator`) | The IOL jury's contact (IOL Board, 21 Dec 2026) | The Contest page: which countries have signed up, each team's and contestant's contest language, and each contestant's accessibility requirements for the individual and team contests, and each team's Team Leader with their WhatsApp phone (added 22 Dec 2026). The Jury page (meeting of 22 Dec 2026): each jury member who has signed up and the observer they bring, with their email, WhatsApp phone, arrival and departure, and where the registration stands; since 1 Jan 2027 also each jury member's photo, to download or to add to the website, their consent answer, and the website's Jury page with its text. The contest, contestants and jury CSVs only | Passports, dates of birth, food, medical notes, payments, and the phones of anyone but Team Leaders, the jury and the jury's observers; cannot open a registration |
| **Super admin** (`super_admin`) | Web/Dev leads | Everything, including assigning roles | Nothing hidden; use only for administration |

## Permission matrix

| Action | TL | Participant | Reg. admin | Finance | Check-in | Welfare | Viewer | Super admin |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Read own delegation | ✅ | own record | ✅ all | ✅ all, no sensitive fields | | ✅ all, read-only | | ✅ |
| Edit delegation, teams, people, travel | own | | ✅ | | | | | ✅ |
| Upload payment proof | own | | ✅ | | | | | ✅ |
| Submit registration | own | | ✅ | | | | | ✅ |
| Approve or reject payments | | | | ✅ | | | | ✅ |
| Dashboard totals | | | ✅ | ✅ | | | ✅ | ✅ |
| List all delegations | | | ✅ | ✅ | | ✅ | | ✅ |
| Incomplete: registrations not submitted yet, and what is missing | | | ✅ | | | | ✅ | ✅ |
| Transport: flights with names, pickup times and buses | | | ✅ edit | | | read | read | ✅ |
| Issue badges | | | ✅ | | | | | ✅ |
| Badges: print files, new QR, staff and volunteer badges, the contacts on the back | | | ✅ | | | | | ✅ |
| Invitation codes: create, send, revoke, download as a PDF | | | ✅ | | | | | ✅ |
| Volunteer applications from the website: read, download, remove | | | ✅ | | | | | ✅ |
| People status list (all countries) | | | ✅ with missing details | ✅ names and stage | ✅ names and stage | | | ✅ |
| Open any country's registration and edit it | | | ✅ | | | | | ✅ |
| Exports (CSV): every file, content editor too (the Jury coordinator: the contest, contestants and jury files only) | | | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Contest page: countries, contest languages, contest accessibility | | | ✅ | | | | | ✅ |
| Jury list: jury members and their observers, with contacts, travel and photos (Jury coordinator too) | | | ✅ | | | | | ✅ |
| Volunteers list: those who signed up, with contacts, travel and photos | | | ✅ | | | | | ✅ |
| The website's Jury page and Volunteers page (content editor too; the Jury coordinator: the Jury page only) | | | ✅ | | | | | ✅ |
| Activity log | | | ✅ | | | | | ✅ |
| Fees (settings) | | | read | ✅ edit | | | | ✅ |
| Scan badges at check-in | | | ✅ | | ✅ | | | ✅ |
| Email delivery log | | | ✅ | | | | | ✅ |
| Passport numbers | own | own | ✅ | | | | | ✅ |
| Food, medical, contest accessibility, phone | own | own | ✅ | | | ✅ | | ✅ |
| Manage roles; create and disable staff accounts | | | | | | | | ✅ |
| Reset own password | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

The API enforces this matrix on every request (`server/auth.js`). Hiding a button in the UI is never the protection.

**Exports are the one exception to least privilege.** Since 30 Oct 2026 every staff role can download every CSV, including the full people file with passports and health notes, because the organisers want each team free to clean and chart its own data. Each download is recorded in the activity log, and the Exports page reminds staff that the files fall under Thailand’s PDPA. To narrow it again, give each entry in `exportsByKind` (`server/admin.js`) a list of roles and check it in the two export routes.

## Sessions

- Signing in sets an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. JavaScript on the page cannot read it.
- A session ends after **2 hours without activity** or **7 days** in total, whichever comes first.
- Changing requests (anything other than reading) must carry the `X-IOL-Request` header, which blocks cross-site form attacks.
- Only a hash of the session token is stored in the database, so a database leak does not expose live sessions.
- Five wrong passwords for the same account within 15 minutes blocks further attempts for 15 minutes.
- **Forgot your password?** sends a 6-digit code (valid 30 minutes). Five wrong guesses retire the code. Setting a new password signs the account out everywhere else and counts as email verification.
- **Shared staff accounts** (one for each team) sign in with a username, such as `finance`, since 1 January 2027. They have no mailbox, so "Forgot your password?" does nothing for them. The longer names they had before (`finance@iol2027.web.app`) and the same name at the website's own address still sign in (`signInAddress` in `server/auth.js`).
- **New staff accounts** for one person use that person's own email address. They are created by a super admin with a role and no usable password. The person receives a setup code (valid 7 days) and sets their own password through "Forgot your password?". Team Leaders never get accounts this way; they use an invitation code.
- A super admin can **disable** an account; that signs the person out and blocks sign-in until it is enabled again.

## Test accounts

Everyone signs in at https://iol2027.ioling.org/portal, and the role decides what opens (staff: https://iol2027.ioling.org/portal/staff). The badge scanner is at https://iol2027.ioling.org/portal/check-in. The test site, https://iol2027-dev.web.app/portal, uses the same API and database, so the same accounts work there too. Until registration opens on 18 January 2027, everything in that database is test data. Staff accounts are usernames without a mailbox and the others use the reserved `.test` domain; the system never sends email to either.

| Role | Signs in as | Linked to |
| --- | --- | --- |
| Team Leader | `tl.thailand@iol2027.test` | Delegation **Thailand (TEST)** |
| Team Leader | `tl.japan@iol2027.test` | Delegation **Japan (TEST)**, to check one country cannot see another |
| Participant | `participant.thailand@iol2027.test` | A contestant in Thailand (TEST) |
| Registration admin | `admin` | |
| Finance admin | `finance` | |
| Check-in staff | `checkin` | |
| Welfare staff | `welfare` | |
| Jury coordinator | `jurycoord` | |
| Content editor | `content` | |
| Viewer | `viewer` | |
| Super admin | `superadmin` | |

**Passwords.** On the shared system each staff account has had its own password since 31 December 2026. They are stored together as JSON in Google Secret Manager, as `iol2027-staff-passwords` in project `iol2027`, and each one is in that team's manual, on the first page of the Thai part and again on the first page of the English part. The country and participant accounts in the table (`@iol2027.test`) were deleted there on the same day; they exist only in a local database after `npm run db:seed-test`, where every account uses the password given in `TEST_ACCOUNT_PASSWORD`.

**Changing one staff password**, for example when someone leaves a team. These accounts have no mailbox, so "Forgot your password?" cannot do it.

1. Choose a password of at least 12 characters that no other account uses.
2. With the database proxy running (`server/README.md`): `NEW_PASSWORD=... DATABASE_URL=... npm run staff:password -- finance`. The account is signed out on every device.
3. Read `iol2027-staff-passwords` (its keys are the longer names, such as `finance@iol2027.web.app`), change that line and save the JSON as a new version: `gcloud secrets versions add iol2027-staff-passwords --data-file=- --project=iol2027`.
4. Correct the password in the Word original of that team's manual, in both the Thai and the English part, save it as a PDF and give the team the new file.

**Do not run `db:seed-test` against the shared database.** It would delete the registrations made with test codes and set every staff account back to one shared password.

Passwords are never committed to the repository. Recreate or reset the local accounts with `npm run db:seed-test` (see `server/README.md`).

### Demo walkthrough: the whole flow with two accounts

| Account | Signs in as | Use it for |
| --- | --- | --- |
| Demo Team Leader | `demo.leader@iol2027.test`, or the address in `DEMO_LEADER_EMAIL` when the data was seeded | **Demoland (TEST)**, at the very start, as if the invitation code had just been used. Go through every step: Team and observers → Payment (any PDF, JPG or PNG works as the proof) → Teams → People → Travel → Review and requests → Consent forms → Submit. |
| Super admin | `superadmin` | The back office, in a second browser or a private window: approve Demoland's payment under **Payments**, follow its people and stages, and read **Email log**. |

Along the way the system sends the Team Leader: proof received, registration submitted (with the invoice as a PDF), payment confirmed (with a link to the Travel step) and, once the registration is submitted, paid and everyone has an arrival and departure, everyone's badges as PDFs (and an updated set the next morning after any change). To a `.test` address they are only recorded (Skipped in the email log); seeded with `DEMO_LEADER_EMAIL` pointing at a real inbox, they arrive there. `npm run db:seed-test` puts Demoland back at the start (pass `DEMO_LEADER_EMAIL` again to keep the real inbox).

### Test invite codes

Unused codes for trying the sign-up itself (invitation code, account, email verification) from scratch. Each works once; `npm run db:seed-test` makes them unused again and removes the accounts made with them. Emails to `.test` addresses are never sent, so the dev site shows the 6-digit email code on screen; sign up with a real address to receive the emails instead.

| Code | Country |
| --- | --- |
| `IOL2027-TST-0001` | Testland (TEST) |
| `IOL2027-TST-0002` | Sampleland (TEST) |

`IOL2027-TST-LOOP` (**Loopland (TEST)**) never gets used up: on the test server each sign-up with it replaces the account made with it before, so the whole account setup can be walked through again and again, with the same `.test` address if you like. A real (production) server treats it as an ordinary single-use code.

A code that has already been used is not reported as wrong: the portal says which country's account it created (with the address partly hidden, e.g. `t•••••@iol2027.test`) and offers to sign in instead.
