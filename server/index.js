import 'dotenv/config'
import crypto from 'node:crypto'
import path from 'node:path'
import cors from 'cors'
import express from 'express'
import multer from 'multer'
import {
  buildProofReceivedEmail,
  buildFinanceAlertEmail,
  buildRegistrationSubmittedEmail,
  buildConsentFormsEmail,
  sendEmail,
} from './email.js'
import { consentFileName, consentFormKind, consentPdf } from './consent-pdf.js'
import { zipStore } from './zip.js'
import { readUpload, removeUpload, saveUpload } from './storage.js'
import { invoicePdf } from './invoice-pdf.js'
import { badgeQrDataUrl, findBadge, issueBadge, missingTravel, sendBadgesIfSettled } from './badges.js'
import {
  DELEGATION_ADMINS, DELEGATION_READERS, HttpError,
  checkPasswordRules, createSession, destroySession, filterMember, hashPassword, loginBlocked, recordLogin, recordWrongCode,
  requireAuth, requireRequestHeader, requireRole, requireVerified, sessionMiddleware, signInAddress, verifyPassword, wrongCodesBlocked,
} from './auth.js'
import { cleanPhone } from './phone.js'
import { checkPassportNumber, checkThaiId, cleanNationality } from './identity.js'
import { delegationFees, feeTier, loadSettings, maxObservers, needsGuardianConsent, pastEarlyBirdGrace } from './fees.js'
import {
  ageProblem, asyncHandler, buildUpdate, camelizeRow, camelizeRows, hashToken, hasNoMailbox, insertAudit, isEmail, missingMemberDetails,
  exposeDevCodes, optionalNumber, optionalString, pool, query, requireDb, requiredString, requirePrintable, portalUrl, withTransaction, NO_MAILBOX, PLAN_OUTDATED,
} from './lib.js'
import { issuePasswordCode, issueVerificationCode } from './codes.js'
import { registerAdminRoutes } from './admin.js'
import { registerBadgeRoutes } from './badge-admin.js'
import { registerContentRoutes, registerPublicContentRoutes } from './content.js'
import { registerJobRoutes } from './jobs.js'
import { registerPeopleRoutes, registerPublicPeopleRoutes } from './people-pages.js'
import { registerVolunteerRoutes } from './volunteers.js'

const port = Number(process.env.PORT || process.env.API_PORT || 4000)

const app = express()
app.set('trust proxy', true)
app.disable('x-powered-by')

// The site and API share an origin (Vite proxy locally, Firebase rewrite in the cloud), so CORS is
// only needed when APP_ORIGIN names a different origin.
const corsOrigins = process.env.APP_ORIGIN?.split(',').map((origin) => origin.trim()).filter(Boolean)
if (corsOrigins?.length) app.use(cors({ origin: corsOrigins, credentials: true }))
app.use(express.json({ limit: '1mb' }))
app.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
// Scheduled work signs in with a Google token, not a session (jobs.js).
registerJobRoutes(app, { missingForSubmission })
// The website's slides, gallery, and Jury and Volunteers pages: public, cached, and never with a session cookie.
registerPublicContentRoutes(app)
registerPublicPeopleRoutes(app)
app.use(sessionMiddleware(requireDb))
app.use(requireRequestHeader)

// PDF, and the image types banks and phones produce: JPG, PNG, WEBP, and HEIC/HEIF (iPhone photos). Some browsers send
// no type for a HEIC file, so its extension decides.
const UPLOAD_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    // Browsers send file names in UTF-8, but multer reads them as Latin-1, so a Mac screenshot's "10.26.39 AM" (with a
    // narrow space) or any Thai name came out garbled (the professor, 30 Nov 2026).
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8')
    const extension = path.extname(file.originalname).toLowerCase()
    if (!UPLOAD_TYPES.has(file.mimetype) && ['.heic', '.heif'].includes(extension)) file.mimetype = `image/${extension.slice(1)}`
    if (UPLOAD_TYPES.has(file.mimetype)) callback(null, true)
    else callback(new HttpError(400, 'Only PDF, JPG, PNG, WEBP and HEIC files are accepted.'))
  },
})
// The files that make up one proof of payment, at most.
const MAX_PROOF_FILES = 10

/**
 * Whether a file's first bytes match its type (recheck of 1 Dec 2026): an empty file, or a web page renamed to .pdf,
 * was stored as a proof or a consent form and then showed as a broken file to the organisers.
 */
function looksLike(file) {
  const b = file.buffer
  if (!b?.length) return false
  if (file.mimetype === 'application/pdf') return b.subarray(0, 1024).includes('%PDF')
  if (file.mimetype === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  if (file.mimetype === 'image/png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (file.mimetype === 'image/webp') return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'
  if (['image/heic', 'image/heif'].includes(file.mimetype)) return b.subarray(4, 8).toString('latin1') === 'ftyp'
  return false
}
function checkFiles(files, kinds = 'PDF, JPG, PNG, WEBP or HEIC file') {
  for (const file of files) {
    if (!file.buffer?.length) throw new HttpError(400, `“${file.originalname}” is empty. Choose the file again.`)
    if (!looksLike(file)) throw new HttpError(400, `“${file.originalname}” is not a readable ${kinds}. Save or export it again, then upload it.`)
  }
}

// Record ids in the address are UUIDs: anything else is a page that does not exist, not a server error.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
app.param(['delegationId', 'memberId', 'travelRecordId', 'teamId', 'attachmentId'], (_req, _res, next, value) => next(UUID.test(value) ? undefined : new HttpError(404, 'Not found.')))

/** A real calendar date written YYYY-MM-DD (2027-02-30 is not one). */
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value

function normalizeRole(role) {
  const value = requiredString(role, 'role').toLowerCase().replaceAll(' ', '_')
  if (!['contestant', 'team_leader', 'observer', 'jury', 'volunteer'].includes(value)) throw new HttpError(400, 'Invalid member role.')
  return value
}

// Food options people tick in People, several at once (IOL Board, 16 Nov 2026). Since the testers' feedback of 14 Dec
// 2026, only religious and vegetarian diets and real food allergies, so the list reads as needs rather than
// preferences; an allergy asks for details in the food notes. Migration 021 moved the earlier options across.
const DIET_OPTIONS = ['No special diet', 'Vegetarian', 'Vegan', 'Halal', 'Kosher', 'Nut allergy', 'Seafood or shellfish allergy', 'Other food allergy']
// Airport pickup and drop-off are from these two airports only.
const AIRPORTS = ['Suvarnabhumi Airport (BKK)', 'Don Mueang Airport (DMK)']
// Arrivals and departures fall within the Olympiad, 21 to 28 July 2027 (IOL Board, 21 Dec 2026): the date is the day
// someone reaches or leaves the hotel, so those who come early or stay on still give a date in this window.
const TRAVEL_WINDOW = { first: '2027-07-21', last: '2027-07-28' }
// Volunteers are expected before the teams (IOL Board, 26 Dec 2026). The day is not settled, so their arrival may be up
// to a week earlier; their departure stays within the Olympiad like everyone's.
const VOLUNTEER_ARRIVAL_FROM = '2027-07-14'
const travelWindow = (kind) => (kind === 'volunteer' ? { ...TRAVEL_WINDOW, arrivalFirst: VOLUNTEER_ARRIVAL_FROM } : TRAVEL_WINDOW)
const ORGANISER_TRAVEL_WINDOW = { first: '2027-07-07', last: '2027-08-11' }
/** The days of the organisers' airport transfers: arrivals on the first hotel night, departures the day after the last. */
const transferDays = (event) => {
  const after = new Date(`${event.hotelLastNight}T12:00:00Z`); after.setUTCDate(after.getUTCDate() + 1)
  return { arrival: event.hotelFirstNight, departure: after.toISOString().slice(0, 10) }
}
const longDate = (iso) => new Date(`${iso}T12:00:00+07:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })
/** True once the end of this day (Bangkok time) has passed. */
const pastDay = (iso, now = new Date()) => now > new Date(`${iso}T23:59:59+07:00`)
const isAdmin = (req) => DELEGATION_ADMINS.includes(req.user.role)

function normalizeDirection(direction) {
  const value = requiredString(direction, 'direction').toLowerCase()
  if (!['arrival', 'departure'].includes(value)) throw new HttpError(400, 'Travel direction must be arrival or departure.')
  return value
}

function normalizeChangeStatus(value) {
  if (!value) return 'open'
  const normalized = String(value).toLowerCase().replaceAll(' ', '_')
  if (!['open', 'submitted_to_loc', 'locked'].includes(normalized)) throw new HttpError(400, 'Invalid travel change status.')
  return normalized
}

/* ------------------------------------------------------------------ */
/* Access control                                                      */
/* ------------------------------------------------------------------ */

/**
 * Throws unless the signed-in user may read (or write) this delegation.
 * Team Leaders reach only their own; other delegations answer 404 so their existence is not revealed.
 */
async function authorizeDelegation(req, delegationId, mode = 'read') {
  const { role, id } = req.user
  if (DELEGATION_ADMINS.includes(role)) return
  if (mode === 'read' && DELEGATION_READERS.includes(role)) return
  if (role === 'team_leader') {
    const owned = await query('SELECT 1 FROM delegations WHERE id = $1 AND account_id = $2', [delegationId, id])
    if (owned.rowCount) return
  }
  throw new HttpError(404, 'Delegation not found.')
}

/** Resolves the delegation that owns a team, member, travel record or attachment. */
async function delegationOf(table, id) {
  const tables = { teams: 'teams', members: 'members', travel: 'travel_records', attachments: 'attachments', payments: 'payments' }
  const result = await query(`SELECT delegation_id FROM ${tables[table]} WHERE id = $1`, [id])
  if (!result.rowCount) throw new HttpError(404, 'Not found.')
  return result.rows[0].delegation_id
}

const delegationAccess = (mode) => asyncHandler(async (req, _res, next) => {
  await authorizeDelegation(req, req.params.delegationId, mode)
  next()
})

const childAccess = (table, param, mode = 'write') => asyncHandler(async (req, _res, next) => {
  req.delegationId = await delegationOf(table, req.params[param])
  await authorizeDelegation(req, req.delegationId, mode)
  next()
})

const signedIn = [requireAuth, requireVerified]

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

app.get('/api/health', asyncHandler(async (_req, res) => {
  if (!pool) return res.status(503).json({ ok: false, database: 'not_configured' })
  const result = await query('SELECT now() AS checked_at')
  res.json({ ok: true, database: 'postgresql', checkedAt: result.rows[0].checked_at })
}))

app.get('/api/registration/options', (_req, res) => {
  res.json({
    memberRoles: ['contestant', 'team_leader', 'observer'],
    teamLimit: [1, 2],
    workingLanguages: ['English', 'French', 'German', 'Russian', 'Spanish', 'Arabic', 'Chinese', 'Other'],
    payment: { collection: 'outside_website', transferFeeInstruction: 'OUR', currency: 'USD' },
  })
})

// "ananya@chula.ac.th" becomes "a•••••@chula.ac.th": enough for the code holder to recognise the account.
const maskEmail = (email) => `${email[0]}•••••${email.slice(email.indexOf('@'))}`

/** Stops an address that has tried many wrong invitation codes, here and at sign-up. */
const limitWrongCodes = asyncHandler(async (req, _res, next) => {
  if (await wrongCodesBlocked(requireDb(), req.ip)) throw new HttpError(429, 'Too many wrong codes. Try again in 15 minutes.')
  next()
})

app.post('/api/registration/invite/verify', limitWrongCodes, asyncHandler(async (req, res) => {
  const code = requiredString(req.body.code, 'invite code').toUpperCase()
  const invite = (await query(
    `SELECT i.code, i.country_territory, i.accredited_organisation, i.max_teams, i.status, i.used_by_account_id, i.kind, i.shared, a.email AS used_by_email
     FROM invite_codes i LEFT JOIN accounts a ON a.id = i.used_by_account_id WHERE i.code = $1`,
    [code],
  )).rows[0]
  // A used code means the Team Leader account already exists (often someone who left before finishing),
  // so the answer sends them to sign in rather than saying the code is wrong. A shared code (jury, volunteers) is never used up.
  if (invite && !invite.shared && (invite.status === 'used' || invite.used_by_account_id)) {
    return res.status(409).json({
      error: `This code has already been used to create the account for ${invite.country_territory}. Sign in with that account instead.`,
      codeUsed: true, countryTerritory: invite.country_territory, accountHint: invite.used_by_email ? maskEmail(invite.used_by_email) : null,
    })
  }
  if (invite?.status !== 'active') {
    await recordWrongCode(requireDb(), req.ip)
    throw new HttpError(404, 'That code was not found. Check the invitation email, or contact the organisers.')
  }
  const { country_territory, accredited_organisation, max_teams, kind } = invite
  res.json({ invite: camelizeRow({ code: invite.code, country_territory, accredited_organisation, max_teams, kind }) })
}))

/* ------------------------------------------------------------------ */
/* Accounts and sessions                                               */
/* ------------------------------------------------------------------ */

async function currentUserPayload(user) {
  if (!user) return { user: null }
  const payload = { user: { ...user } }
  if (user.role === 'team_leader') {
    const d = await query('SELECT id, country_territory, kind FROM delegations WHERE account_id = $1 ORDER BY created_at LIMIT 1', [user.id])
    payload.user.delegationId = d.rows[0]?.id ?? null
    payload.user.country = d.rows[0]?.country_territory ?? null
    // A country's national representative, or a jury member or volunteer registering themselves.
    payload.user.kind = d.rows[0]?.kind ?? 'country'
  }
  return payload
}

async function userById(id) {
  const row = (await query('SELECT id, email, full_name, role, member_id, email_verified_at FROM accounts WHERE id = $1', [id])).rows[0]
  return { id: row.id, email: row.email, fullName: row.full_name, role: row.role, memberId: row.member_id, emailVerified: Boolean(row.email_verified_at) }
}

app.get('/api/auth/me', asyncHandler(async (req, res) => {
  res.json(await currentUserPayload(req.user))
}))

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  // An email address, or the username of one of the organising team's accounts.
  const typed = requiredString(req.body.email, 'Email').toLowerCase()
  const email = await signInAddress(requireDb(), typed)
  const password = typeof req.body.password === 'string' ? req.body.password : ''
  if (await loginBlocked(requireDb(), email)) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes, or reset your password.')
  const result = await query('SELECT id, password_hash, disabled_at FROM accounts WHERE lower(email) = $1', [email])
  const account = result.rows[0]
  const ok = Boolean(account && !account.disabled_at && verifyPassword(password, account.password_hash))
  await recordLogin(requireDb(), email, req.ip, ok)
  if (!ok) throw new HttpError(401, `That ${typed.includes('@') ? 'email' : 'username'} and password do not match an account.`)
  await createSession(requireDb(), req, res, account.id)
  res.json(await currentUserPayload(await userById(account.id)))
}))

app.post('/api/auth/logout', asyncHandler(async (req, res) => {
  await destroySession(requireDb(), req, res)
  res.status(204).end()
}))

app.post('/api/auth/password-reset/request', asyncHandler(async (req, res) => {
  const email = requiredString(req.body.email, 'Email').toLowerCase()
  const account = (await query('SELECT id, email, full_name, disabled_at FROM accounts WHERE lower(email) = $1', [email])).rows[0]
  let sent = {}
  if (account && !account.disabled_at) {
    const recent = await query(`SELECT 1 FROM password_reset_tokens WHERE account_id = $1 AND created_at > now() - interval '60 seconds'`, [account.id])
    if (!recent.rowCount) sent = await issuePasswordCode({ id: account.id, email: account.email, fullName: account.full_name })
  }
  // The same answer whether or not the account exists, so this form cannot be used to discover accounts.
  res.status(202).json({ ok: true, developmentCode: sent.developmentCode })
}))

app.post('/api/auth/password-reset/confirm', asyncHandler(async (req, res) => {
  const email = requiredString(req.body.email, 'Email').toLowerCase()
  const code = requiredString(req.body.code, 'Code')
  checkPasswordRules(req.body.password)
  // A wrong guess must still be recorded, so the outcome is decided inside the transaction and thrown after it commits.
  const outcome = await withTransaction(async (client) => {
    const account = (await client.query('SELECT id, disabled_at FROM accounts WHERE lower(email) = $1', [email])).rows[0]
    if (!account || account.disabled_at) return null
    const token = (await client.query(
      `SELECT id, token_hash FROM password_reset_tokens
       WHERE account_id = $1 AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [account.id],
    )).rows[0]
    if (!token) return null
    const given = Buffer.from(hashToken(code), 'hex')
    const stored = Buffer.from(token.token_hash, 'hex')
    if (!(given.length === stored.length && crypto.timingSafeEqual(given, stored))) {
      // Five wrong guesses retire the code, so it cannot be found by trying every number.
      await client.query(`UPDATE password_reset_tokens SET attempts = attempts + 1, used_at = CASE WHEN attempts + 1 >= 5 THEN now() END WHERE id = $1`, [token.id])
      return null
    }
    await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE account_id = $1 AND used_at IS NULL', [account.id])
    // Using the emailed code proves the address, so it also counts as email verification.
    await client.query('UPDATE accounts SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $2', [hashPassword(req.body.password), account.id])
    await client.query('DELETE FROM sessions WHERE account_id = $1', [account.id])
    await client.query('DELETE FROM login_attempts WHERE lower(email) = $1 AND NOT succeeded', [email])
    await insertAudit(client, { actorAccountId: account.id, eventType: 'password_reset', entityType: 'account', entityId: account.id })
    return account.id
  })
  if (!outcome) throw new HttpError(400, 'That code is wrong or has expired. Ask for a new one.')
  await createSession(requireDb(), req, res, outcome)
  res.json(await currentUserPayload(await userById(outcome)))
}))

app.post('/api/registration/team-leader-account', limitWrongCodes, asyncHandler(async (req, res) => {
  const inviteCode = requiredString(req.body.inviteCode, 'Invitation code').toUpperCase()
  const email = requiredString(req.body.email, 'Email').toLowerCase()
  // The national representative's name is asked in Team and observers, not at sign-up (since 12 Nov 2026).
  const fullName = optionalString(req.body.fullName) ?? ''
  if (!isEmail(email)) throw new HttpError(400, 'Enter an email address like name@example.org.')
  if (hasNoMailbox(email)) throw new HttpError(400, NO_MAILBOX)
  checkPasswordRules(req.body.password)

  const created = await withTransaction(async (client) => {
    const invite = (await client.query(
      `SELECT * FROM invite_codes WHERE code = $1 AND status = 'active' AND (shared OR used_by_account_id IS NULL) FOR UPDATE`,
      [inviteCode],
    )).rows[0]
    if (!invite) throw new HttpError(404, 'That code was not found or has already been used.')
    // The reusable test code (test servers only) replaces the account made with it last time, so the
    // sign-up can be tried again and again, with the same email address if wanted.
    const reuse = invite.reusable && exposeDevCodes
    if (reuse) {
      for (const previous of (await client.query('SELECT id, account_id FROM delegations WHERE invite_code_id = $1', [invite.id])).rows) {
        await client.query('DELETE FROM delegations WHERE id = $1', [previous.id])
        await client.query(`DELETE FROM accounts WHERE id = $1 AND role = 'team_leader'`, [previous.account_id])
      }
    }
    // An existing account is never modified here: that would let anyone holding a code reset its password.
    const existing = await client.query('SELECT 1 FROM accounts WHERE lower(email) = $1', [email])
    if (existing.rowCount) throw new HttpError(409, 'An account with this email already exists. Sign in instead.')

    const account = (await client.query(
      `INSERT INTO accounts (email, full_name, password_hash, role) VALUES ($1, $2, $3, 'team_leader') RETURNING *`,
      [email, fullName, hashPassword(req.body.password)],
    )).rows[0]
    // A jury member or volunteer registers only themselves (a jury member may bring an observer): no teams, no contestants.
    const country = invite.kind === 'country'
    const delegation = (await client.query(
      `INSERT INTO delegations (account_id, invite_code_id, country_territory, accredited_organisation,
         national_representative_name, team_leader_email, registration_contact_email, number_of_teams, number_of_contestants, number_of_observers, fee_category, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $9, 0, $8, $10) RETURNING *`,
      [account.id, invite.id, invite.country_territory, invite.accredited_organisation, fullName, email, country ? invite.contact_email : email, invite.fee_category, 4, invite.kind],
    )).rows[0]
    // Team Leaders are named in Team and observers, which adds their records to People.
    if (country) await ensureTeams(client, delegation)
    if (!reuse && !invite.shared) await client.query(`UPDATE invite_codes SET status = 'used', used_at = now(), used_by_account_id = $1, updated_at = now() WHERE id = $2`, [account.id, invite.id])
    await insertAudit(client, { actorAccountId: account.id, delegationId: delegation.id, eventType: 'team_leader_account_created', entityType: 'delegation', entityId: delegation.id, details: { inviteCode } })
    return { account, delegation }
  }).catch(async (error) => {
    if (error.status === 404) await recordWrongCode(requireDb(), req.ip)
    throw error
  })

  await createSession(requireDb(), req, res, created.account.id)
  const verification = await issueVerificationCode({ id: created.account.id, email, fullName, countryTerritory: created.delegation.country_territory, kind: created.delegation.kind })
  res.status(201).json({
    ...(await currentUserPayload({ id: created.account.id, email, fullName, role: 'team_leader', memberId: null, emailVerified: false })),
    ...verification,
  })
}))

app.post('/api/auth/verify-email/request', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.emailVerified) return res.json({ alreadyVerified: true })
  const recent = await query(`SELECT 1 FROM email_verification_tokens WHERE account_id = $1 AND created_at > now() - interval '60 seconds'`, [req.user.id])
  if (recent.rowCount) throw new HttpError(429, 'A code was sent less than a minute ago. Please wait before asking for another.')
  const d = await query('SELECT country_territory, kind FROM delegations WHERE account_id = $1 LIMIT 1', [req.user.id])
  res.status(201).json(await issueVerificationCode({ ...req.user, countryTerritory: d.rows[0]?.country_territory, kind: d.rows[0]?.kind }))
}))

// A mistyped address can be corrected until it is confirmed (review of 27 Nov 2026), then a new code goes to the new one.
app.post('/api/auth/verify-email/change-address', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.emailVerified) throw new HttpError(409, 'This address is already confirmed. To change it, contact the organisers.')
  const email = requiredString(req.body.email, 'Email').toLowerCase()
  if (!isEmail(email)) throw new HttpError(400, 'Enter an email address like name@example.org.')
  if (hasNoMailbox(email)) throw new HttpError(400, NO_MAILBOX)
  // Each change sends a code, so a few an hour (it also skips the one-a-minute wait on resending).
  const changes = await query(
    `SELECT count(*)::int AS n FROM audit_events WHERE actor_account_id = $1 AND event_type = 'unverified_email_changed' AND created_at > now() - interval '1 hour'`,
    [req.user.id])
  if (changes.rows[0].n >= 3) throw new HttpError(429, 'The address was changed several times in the last hour. Please wait a little, or write to iol2027.th@gmail.com.')
  const country = await withTransaction(async (client) => {
    const taken = await client.query('SELECT 1 FROM accounts WHERE lower(email) = $1 AND id <> $2', [email, req.user.id])
    if (taken.rowCount) throw new HttpError(409, 'An account with this email already exists. Sign in with it instead.')
    await client.query('UPDATE accounts SET email = $1, updated_at = now() WHERE id = $2', [email, req.user.id])
    await client.query('DELETE FROM email_verification_tokens WHERE account_id = $1 AND used_at IS NULL', [req.user.id])
    const d = (await client.query(
      `UPDATE delegations SET team_leader_email = $1, registration_contact_email = CASE WHEN kind = 'country' THEN registration_contact_email ELSE $1 END, updated_at = now()
       WHERE account_id = $2 RETURNING id, country_territory, kind`, [email, req.user.id])).rows[0]
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: d?.id ?? null, eventType: 'unverified_email_changed', entityType: 'account', entityId: req.user.id, details: { email } })
    return d
  })
  res.status(201).json({ ...(await issueVerificationCode({ ...req.user, email, countryTerritory: country?.country_territory, kind: country?.kind })), email })
}))

app.post('/api/auth/verify-email', requireAuth, asyncHandler(async (req, res) => {
  const code = requiredString(req.body.code, 'Verification code')
  await withTransaction(async (client) => {
    const token = (await client.query(
      `SELECT id FROM email_verification_tokens
       WHERE account_id = $1 AND token_hash = $2 AND used_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [req.user.id, hashToken(code)],
    )).rows[0]
    if (!token) throw new HttpError(400, 'That code is wrong or has expired. Ask for a new one.')
    await client.query('UPDATE email_verification_tokens SET used_at = now() WHERE id = $1', [token.id])
    await client.query('UPDATE accounts SET email_verified_at = now(), updated_at = now() WHERE id = $1', [req.user.id])
  })
  res.json(await currentUserPayload({ ...req.user, emailVerified: true }))
}))

/* ------------------------------------------------------------------ */
/* Delegation (Team Leader, or staff by role)                          */
/* ------------------------------------------------------------------ */

const TEAM_LETTERS = ['A', 'B']

/**
 * Keeps the team rows in step with number_of_teams: adds missing teams, removes unused extra ones. One team is named
 * after the country, two are its A and B teams (Team and observers shows the same names); a name changed in Teams
 * is kept.
 */
async function ensureTeams(db, delegation) {
  const want = Math.min(Math.max(Number(delegation.number_of_teams) || 1, 1), 2)
  const existing = (await db.query('SELECT * FROM teams WHERE delegation_id = $1 ORDER BY code', [delegation.id])).rows
  const prefix = delegation.country_territory.replace(/\s*\(TEST\)\s*/i, '').trim()
  const short = prefix.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()
  const defaultName = (i, count) => (count === 1 ? prefix : `${prefix} ${TEAM_LETTERS[i]}`)
  for (let i = existing.length; i < want; i++) {
    await db.query(
      `INSERT INTO teams (delegation_id, name, code, status) VALUES ($1, $2, $3, 'draft') ON CONFLICT DO NOTHING`,
      [delegation.id, defaultName(i, want), `${short}-${TEAM_LETTERS[i]}`],
    )
  }
  for (const team of existing.slice(want)) {
    const used = await db.query('SELECT 1 FROM members WHERE team_id = $1 LIMIT 1', [team.id])
    if (!used.rowCount) await db.query('DELETE FROM teams WHERE id = $1', [team.id])
  }
  const defaults = [prefix, ...TEAM_LETTERS.map((letter) => `${prefix} ${letter}`)]
  const teams = (await db.query('SELECT id, name FROM teams WHERE delegation_id = $1 ORDER BY code', [delegation.id])).rows
  for (const [i, team] of teams.entries()) {
    const name = defaultName(i, teams.length)
    if (team.name !== name && defaults.includes(team.name)) await db.query('UPDATE teams SET name = $1, updated_at = now() WHERE id = $2', [name, team.id])
  }
}

function openPaymentQuery(db, delegationId) {
  return db.query(
    `SELECT * FROM payments WHERE delegation_id = $1 AND status IN ('awaiting_proof', 'rejected', 'awaiting_review')
     ORDER BY created_at DESC LIMIT 1`,
    [delegationId],
  )
}

app.get('/api/registration/delegations/:delegationId', ...signedIn, delegationAccess('read'), asyncHandler(async (req, res) => {
  const id = req.params.delegationId
  const delegationResult = await query('SELECT * FROM delegations WHERE id = $1', [id])
  if (!delegationResult.rowCount) throw new HttpError(404, 'Delegation not found.')
  const delegation = delegationResult.rows[0]
  const [settings, teams, members, travel, payments, attachments, badges] = await Promise.all([
    loadSettings(requireDb()),
    query('SELECT * FROM teams WHERE delegation_id = $1 ORDER BY code', [id]),
    query(`SELECT * FROM members WHERE delegation_id = $1 ORDER BY CASE role WHEN 'contestant' THEN 1 WHEN 'observer' THEN 2 ELSE 0 END, created_at`, [id]),
    query(
      // The people on a trip stand in the order People lists them, whichever order they were ticked or saved in.
      `SELECT tr.*, ${PLAN_OUTDATED} AS plan_outdated,
         COALESCE(json_agg(m.id ORDER BY CASE m.role WHEN 'contestant' THEN 1 WHEN 'observer' THEN 2 ELSE 0 END, m.created_at) FILTER (WHERE m.id IS NOT NULL), '[]'::json) AS member_ids
       FROM travel_records tr LEFT JOIN travel_record_people trp ON trp.travel_record_id = tr.id LEFT JOIN members m ON m.id = trp.member_id
       WHERE tr.delegation_id = $1 GROUP BY tr.id ORDER BY tr.direction, tr.local_date, tr.local_time, tr.created_at`,
      [id],
    ),
    query('SELECT * FROM payments WHERE delegation_id = $1 ORDER BY created_at DESC', [id]),
    query(`SELECT id, member_id, payment_id, kind, original_filename, mime_type, size_bytes, created_at FROM attachments WHERE delegation_id = $1 ORDER BY created_at DESC`, [id]),
    query(`SELECT bc.member_id, bc.status, bc.issued_at FROM badge_credentials bc JOIN members m ON m.id = bc.member_id WHERE m.delegation_id = $1`, [id]),
  ])
  if (payments.rows[0]) payments.rows[0] = await catchUpFeeTier(requireDb(), payments.rows[0], settings.fees)
  // Once an invoice exists, at its fee tier, so the Payment step and the invoice agree.
  const fees = delegationFees(settings.fees, delegation, payments.rows[0]?.fee_tier)
  res.json({
    delegation: camelizeRow(delegation),
    fees,
    // teamFees are the first and second team's fees at this rate and tier, so Team and observers can show the total as it changes.
    feeRules: {
      maxObserversPerTeam: settings.fees.maxObserversPerTeam, singleRoomFee: settings.fees.singleRoomFee, observerFee: settings.fees.observerFee, currency: settings.fees.currency,
      teamFees: settings.fees.teamFees[fees.tier][fees.category] ?? settings.fees.teamFees[fees.tier].accredited,
    },
    guardianConsent: settings.guardianConsent,
    // Deadlines and wording shown beside the steps, and the choices People and Travel offer.
    event: { ...settings.event, languagesLocked: pastDay(settings.event.languageLock), travelLocked: pastDay(settings.event.travelDeadline), peopleLocked: pastDay(settings.event.peopleDeadline), earlyBirdEnds: settings.fees.earlyBirdEnds, registrationEnds: settings.fees.registrationEnds },
    options: { diets: DIET_OPTIONS, airports: AIRPORTS, travelWindow: travelWindow(delegation.kind) },
    bank: settings.invoice.bank,
    teams: camelizeRows(teams.rows),
    members: camelizeRows(members.rows.map((m) => ({ ...filterMember(m, req.user.role), needs_guardian_consent: needsGuardianConsent(m, settings.guardianConsent) }))),
    travelRecords: camelizeRows(travel.rows),
    payments: camelizeRows(payments.rows),
    attachments: camelizeRows(attachments.rows),
    badges: camelizeRows(badges.rows),
  })
}))

app.patch('/api/registration/delegations/:delegationId', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  const body = { ...req.body }
  const current = (await query('SELECT number_of_teams, number_of_observers, fee_category, single_rooms, kind, needs_accommodation, registration_status, national_representative_name FROM delegations WHERE id = $1', [req.params.delegationId])).rows[0]
  if (!current) throw new HttpError(404, 'Delegation not found.')
  const country = current.kind === 'country'
  // A jury member registers themselves and may bring one observer; a volunteer comes alone.
  if (!country && 'numberOfTeams' in body) throw new HttpError(400, 'Jury members and volunteers register without a team.')
  if (current.kind === 'volunteer' && (Number(body.numberOfObservers) > 0 || (Array.isArray(body.observerTeams) && body.observerTeams.length))) throw new HttpError(400, 'Volunteers register on their own, without an observer.')
  if ('needsAccommodation' in body && typeof body.needsAccommodation !== 'boolean') throw new HttpError(400, 'Say whether you need a hotel room.')
  // Team and observers sets the amount paid, so it is locked once the proof of payment is in (admins can still change it).
  if (['numberOfTeams', 'numberOfObservers', 'observerTeams', 'singleRooms'].some((key) => key in body) && !DELEGATION_ADMINS.includes(req.user.role) && await proofIsIn(requireDb(), req.params.delegationId)) {
    throw new HttpError(409, country
      ? 'Your proof of payment has been uploaded, so Team and observers is locked: it sets the amount you paid. Email the organisers to change it.'
      : 'Your proof of payment has been uploaded, so your room and observer choices are locked: they set the amount you paid. Email the organisers to change them.')
  }
  // Once submitted, what sets the fees is locked too: a jury member or volunteer with nothing to pay submits without a
  // proof, and a single room or an observer added afterwards would owe money nobody invoiced (recheck of 30 Nov 2026).
  if (current.registration_status !== 'draft' && !DELEGATION_ADMINS.includes(req.user.role)
    && (['numberOfTeams', 'numberOfObservers', 'observerTeams', 'singleRooms'].some((key) => key in body)
      || ('needsAccommodation' in body && body.needsAccommodation !== current.needs_accommodation))) {
    throw new HttpError(409, `Your registration has been submitted, so ${country ? 'Team and observers' : 'your room and observer choices'} can no longer change here. Email the organisers to change ${country ? 'it' : 'them'}.`)
  }
  const { fees } = await loadSettings(requireDb())
  // Without a hotel room there is no single room to pay for.
  if (body.needsAccommodation === false && body.singleRooms) body.singleRooms = { ...body.singleRooms, teamLeaders: [false] }
  if ('numberOfTeams' in body) {
    const teams = Number(body.numberOfTeams)
    if (![1, 2].includes(teams)) throw new HttpError(400, 'A country can register one or two teams.')
    if (teams === 2 && current.fee_category === 'non_accredited') throw new HttpError(400, 'A country or territory that is not accredited can register one team.')
    body.numberOfTeams = teams
    body.numberOfContestants = teams * 4
  }
  const teams = body.numberOfTeams ?? current.number_of_teams
  const perTeam = fees.maxObserversPerTeam
  // More observers than that are agreed by email, case by case, and added by the organisers from the back office (IOL
  // Board, 21 Dec 2026), so the limit is the country's, not theirs.
  // A representative keeps (or cuts) the observers already agreed for a team, but cannot add past the limit.
  const extraAllowed = DELEGATION_ADMINS.includes(req.user.role)
  const savedTeams = Array.isArray(current.single_rooms?.observerTeams) ? current.single_rooms.observerTeams.slice(0, current.number_of_observers ?? 0) : []
  const teamLimit = (t) => Math.max(perTeam, savedTeams.filter((x) => x === t).length)
  // Observers are added team by team in Team and observers: observerTeams says which team each one comes with (0 for
  // the first, 1 for the second), at most perTeam a team, and sets the number of observers.
  if ('observerTeams' in body) {
    const list = body.observerTeams
    if (!Array.isArray(list) || list.some((t) => !Number.isInteger(t) || t < 0 || t >= teams)) throw new HttpError(400, 'Each observer must come with one of your teams.')
    if (list.length > 20) throw new HttpError(400, 'Too many observers.')
    if (!extraAllowed && TEAM_LETTERS.some((_, t) => list.filter((x) => x === t).length > teamLimit(t))) throw new HttpError(400, `Up to ${perTeam} ${perTeam === 1 ? 'observer' : 'observers'} per team. To ask for more, email the organisers at iol2027.th@gmail.com.`)
    body.numberOfObservers = list.length
  } else if ('numberOfObservers' in body) {
    const observers = Number(body.numberOfObservers)
    const most = extraAllowed ? 20 : Math.max(maxObservers(fees, teams), current.number_of_observers ?? 0)
    if (!Number.isInteger(observers) || observers < 0 || observers > most) throw new HttpError(400, `Up to ${perTeam} observers per team: ${most} for ${teams === 1 ? 'one team' : 'two teams'}.`)
    body.numberOfObservers = observers
  }
  // One yes or no per Team Leader (one per team) and per observer, kept the same length as those numbers, and the team
  // each observer comes with (filled in team by team where it was never chosen).
  if ('singleRooms' in body || 'numberOfTeams' in body || 'numberOfObservers' in body) {
    const given = body.singleRooms ?? current.single_rooms ?? {}
    if (typeof given !== 'object') throw new HttpError(400, 'Single rooms must list each Team Leader and observer.')
    const fit = (list, length) => Array.from({ length }, (_, i) => Boolean(Array.isArray(list) ? list[i] : false))
    const observers = body.numberOfObservers ?? current.number_of_observers
    const chosen = body.observerTeams ?? current.single_rooms?.observerTeams ?? []
    const observerTeams = Array.from({ length: observers }, (_, i) => (Number.isInteger(chosen[i]) && chosen[i] < teams ? chosen[i] : Math.min(Math.floor(i / Math.max(perTeam, 1)), teams - 1)))
    body.singleRooms = { teamLeaders: fit(given.teamLeaders, teams), observers: fit(given.observers, observers), observerTeams }
  }
  delete body.observerTeams
  // Who registers, and whether they lead a team, from Team and observers. Not locked by the proof: names do not change
  // fees. The national representative is the country's one main contact, even with two teams, and may lead either team
  // or neither (representativeTeam 0, 1 or null). Each team has its own Team Leader (IOL Board, 16 Nov 2026); the other
  // Team Leaders are added in People, after the payment, as some countries do not know them yet (IOL Board, 21 Dec 2026).
  // Pages from before then still send their names here (teamLeaderNames), and those are kept.
  let leaderNames = null
  let selfName = null
  if (['nationalRepresentativeName', 'representativeTeam', 'representativeIsTeamLeader', 'teamLeaderNames'].some((key) => key in body)) {
    const name = requiredString(body.nationalRepresentativeName, country ? 'National representative’s name' : 'Your full name')
    if (name.length > 200) throw new HttpError(400, 'The name must be at most 200 characters.')
    body.nationalRepresentativeName = name
    if (country) {
      // Pages from before 17 Nov 2026 send representativeIsTeamLeader, meaning the first team.
      const team = 'representativeTeam' in body ? body.representativeTeam
        : typeof body.representativeIsTeamLeader === 'boolean' ? (body.representativeIsTeamLeader ? 0 : null) : undefined
      if (team === undefined) throw new HttpError(400, 'Say whether the national representative is also a Team Leader, and of which team.')
      if (team !== null && (!Number.isInteger(team) || team < 0 || team >= teams)) throw new HttpError(400, 'Choose one of your teams for the national representative.')
      const given = Array.isArray(body.teamLeaderNames) ? body.teamLeaderNames : []
      leaderNames = Array.from({ length: teams }, (_, i) => (i === team ? name : String(given[i] ?? '').trim().slice(0, 200)))
      body.representativeTeam = team
      body.representativeIsTeamLeader = team !== null
    } else {
      selfName = name
      delete body.representativeTeam
      delete body.representativeIsTeamLeader
    }
  }
  delete body.teamLeaderNames
  if ('completedSteps' in body) {
    const allowed = ['start', 'setup', 'teams', 'people', 'welfare', 'travel']
    if (!Array.isArray(body.completedSteps) || body.completedSteps.some((s) => !allowed.includes(s))) throw new HttpError(400, 'Invalid step list.')
    body.completedSteps = [...new Set(body.completedSteps)]
  }
  if (body.mobileWhatsapp) body.mobileWhatsapp = requirePhone(body.mobileWhatsapp, 'Phone')
  if (body.declaredArrivalDate && body.declaredDepartureDate && body.declaredDepartureDate < body.declaredArrivalDate) {
    throw new HttpError(400, 'Departure must be on or after the arrival date.')
  }
  const fieldMap = {
    mobileWhatsapp: 'mobile_whatsapp',
    registrationContactEmail: 'registration_contact_email',
    numberOfTeams: 'number_of_teams',
    numberOfContestants: 'number_of_contestants',
    numberOfObservers: 'number_of_observers',
    declaredArrivalDate: 'declared_arrival_date',
    declaredDepartureDate: 'declared_departure_date',
    stayWindowNote: 'stay_window_note',
    welfareNote: 'welfare_note',
    contestantRoomType: 'contestant_room_type',
    completedSteps: 'completed_steps',
    singleRooms: 'single_rooms',
    nationalRepresentativeName: 'national_representative_name',
    representativeIsTeamLeader: 'representative_is_team_leader',
    representativeTeam: 'representative_team',
    needsAccommodation: 'needs_accommodation',
  }
  const delegation = await withTransaction(async (client) => {
    // A jury member who adds an observer after their own consent form went out: the forms go once more, both of them,
    // when the observer's details are in.
    if (!country && (body.numberOfObservers ?? 0) > (current.number_of_observers ?? 0)) await client.query('UPDATE delegations SET consent_forms_emailed_at = NULL WHERE id = $1', [req.params.delegationId])
    const { sets, values } = buildUpdate(body, fieldMap)
    values.push(req.params.delegationId)
    const result = await client.query(`UPDATE delegations SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`, values)
    if (!result.rowCount) throw new HttpError(404, 'Delegation not found.')
    // Down to one team: the second team's Team Leader goes with it, and its contestants wait for a team again, so the
    // second team can be removed.
    if (country && result.rows[0].number_of_teams === 1) {
      const extra = (await client.query('SELECT id FROM teams WHERE delegation_id = $1 ORDER BY code OFFSET 1', [result.rows[0].id])).rows.map((t) => t.id)
      if (extra.length) {
        await client.query(`DELETE FROM members WHERE role = 'team_leader' AND team_id = ANY($1)`, [extra])
        await client.query('UPDATE members SET team_id = NULL, updated_at = now() WHERE team_id = ANY($1)', [extra])
      }
    }
    if (country && ('numberOfTeams' in body || leaderNames)) await ensureTeams(client, result.rows[0])
    if (leaderNames) await syncTeamLeaders(client, result.rows[0], leaderNames, current.national_representative_name)
    if (selfName) await syncSelf(client, result.rows[0], selfName, current.national_representative_name)
    if (leaderNames || selfName) {
      // The account is the representative's (or the jury member's or volunteer's own): emails and the page header greet them by this name.
      await client.query('UPDATE accounts SET full_name = $1, updated_at = now() WHERE id = $2', [body.nationalRepresentativeName, result.rows[0].account_id])
      if (!('singleRooms' in body)) await syncSingleRooms(client, result.rows[0].id)
    }
    // An invoice not paid yet follows the new numbers, as it does when Finance changes the fees, and the answers
    // reach the Team Leaders' and observers' records in People.
    if ('singleRooms' in body) await syncSingleRooms(client, result.rows[0].id)
    if (['singleRooms', 'numberOfObservers', 'numberOfTeams', 'feeCategory'].some((k) => k in body)) {
      const open = (await client.query(`SELECT id, fee_tier FROM payments WHERE delegation_id = $1 AND status IN ('awaiting_proof', 'rejected')`, [result.rows[0].id])).rows
      for (const p of open) await client.query('UPDATE payments SET amount_due = $1, updated_at = now() WHERE id = $2', [delegationFees(fees, result.rows[0], p.fee_tier).total, p.id])
    }
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.params.delegationId, eventType: 'delegation_updated', entityType: 'delegation', entityId: req.params.delegationId, details: { fields: Object.keys(req.body) } })
    return result.rows[0]
  })
  res.json({ delegation: camelizeRow(delegation) })
}))

const MAX_INVOICES = 5
const cents = (amount) => Math.round(Number(amount) * 100)

/**
 * The invoices a Team Leader asked for: one, or several with a payer and an amount each, which together must make
 * the total exactly. Returns [{ recipientName, recipientAddress, recipientTin, amount }].
 */
function cleanInvoices(body, total) {
  const one = (item, where) => {
    const tin = optionalString(item.recipientTin)
    if (tin && tin.length > 40) throw new HttpError(400, `${where}Tax identification number must be at most 40 characters.`)
    const invoice = { recipientName: requiredString(item.recipientName, `${where}Invoice recipient name`), recipientAddress: optionalString(item.recipientAddress), recipientTin: tin }
    if (invoice.recipientName.length > 200) throw new HttpError(400, `${where}Invoice recipient name: at most 200 characters.`)
    if ((invoice.recipientAddress ?? '').length > 500) throw new HttpError(400, `${where}Invoice recipient address: at most 500 characters.`)
    requirePrintable(invoice.recipientName, `${where}Invoice recipient name`); requirePrintable(invoice.recipientAddress, `${where}Invoice recipient address`)
    return invoice
  }
  const list = Array.isArray(body.invoices) && body.invoices.length > 1 ? body.invoices : null
  if (!list) return [{ ...one(body, ''), amount: total }]
  if (list.length > MAX_INVOICES) throw new HttpError(400, `The fees can be split into at most ${MAX_INVOICES} invoices.`)
  const invoices = list.map((item, i) => {
    const where = `Invoice ${i + 1}: `
    const amount = Number(item.amount)
    // Whole cents only: 1200 or 1200.50, not 1200.505.
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - cents(amount)) > 1e-6) throw new HttpError(400, `${where}Enter an amount in US dollars, such as 1200 or 1200.50.`)
    return { ...one(item, where), amount: cents(amount) / 100 }
  })
  const sum = invoices.reduce((s, item) => s + cents(item.amount), 0)
  if (sum !== cents(total)) {
    const gap = (cents(total) - sum) / 100
    throw new HttpError(400, `The invoice amounts add up to USD ${(sum / 100).toLocaleString('en-US')}, not the total of USD ${total.toLocaleString('en-US')}. ${gap > 0 ? `Add USD ${gap.toLocaleString('en-US')}` : `Take off USD ${(-gap).toLocaleString('en-US')}`}.`)
  }
  return invoices
}

app.put('/api/registration/delegations/:delegationId/invoice', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  const settings = await loadSettings(requireDb())
  const payment = await withTransaction(async (client) => {
    const delegation = (await client.query('SELECT * FROM delegations WHERE id = $1 FOR UPDATE', [req.params.delegationId])).rows[0]
    // The amount comes from the first step (teams, observers, single rooms), so it is saved first (feedback of 17 Dec
    // 2026): an invoice made before it charged for answers never given, and sending the proof then locked them.
    if (!DELEGATION_ADMINS.includes(req.user.role) && !(delegation?.completed_steps ?? []).includes('setup')) {
      throw new HttpError(409, `Save ${(delegation?.kind ?? 'country') === 'country' ? 'Team and observers' : 'Room'} first: the amount on the invoice depends on it.`)
    }
    const fees = delegationFees(settings.fees, delegation)
    const invoices = cleanInvoices(req.body, fees.total)
    const [first] = invoices
    // The first invoice's payer is also kept in the payer columns, which a single invoice uses on its own.
    const values = [first.recipientName, first.recipientAddress, invoices.length, invoices.length > 1 ? JSON.stringify(invoices) : null, fees.total, fees.tier, first.recipientTin]
    // Locked once the proof of payment is in, as Team and observers is: saving recalculates the amount and the fee rate.
    if (!DELEGATION_ADMINS.includes(req.user.role) && await proofIsIn(client, delegation.id)) {
      throw new HttpError(409, 'Your proof of payment has been uploaded, so the invoice details are locked. Email the organisers to change them.')
    }
    const open = (await openPaymentQuery(client, delegation.id)).rows[0]
    let row
    if (open) {
      row = (await client.query(
        `UPDATE payments SET invoice_recipient_name = $1, invoice_recipient_address = $2, invoice_count = $3, invoice_splits = $4, invoice_split_note = NULL,
           amount_due = $5, fee_tier = $6, invoice_recipient_tin = $7, updated_at = now() WHERE id = $8 RETURNING *`,
        [...values, open.id],
      )).rows[0]
    } else {
      const short = delegation.country_territory.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()
      const reference = `${short}-IOL2027-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
      row = (await client.query(
        `INSERT INTO payments (delegation_id, invoice_recipient_name, invoice_recipient_address, invoice_count, invoice_splits, amount_due, fee_tier, invoice_recipient_tin,
           currency, payment_reference, status, invoice_number)
         VALUES ($8, $1, $2, $3, $4, $5, $6, $7, 'USD', $9, 'awaiting_proof', 'IOL2027/' || nextval('invoice_number_seq')) RETURNING *`,
        [...values, delegation.id, reference],
      )).rows[0]
    }
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: delegation.id, eventType: 'invoice_saved', entityType: 'payment', entityId: row.id, details: { amountDue: fees.total } })
    return row
  })
  res.json({ payment: camelizeRow(payment) })
}))

// The invoice as a PDF: the same document the "registration submitted" email attaches. A split invoice is one file per
// payer: ?part=2 is the second (IOL2027/23-2).
app.get('/api/registration/delegations/:delegationId/invoice', ...signedIn, delegationAccess('read'), asyncHandler(async (req, res) => {
  const d = (await query('SELECT * FROM delegations WHERE id = $1', [req.params.delegationId])).rows[0]
  if (!d) throw new HttpError(404, 'Delegation not found.')
  const latest = (await query('SELECT * FROM payments WHERE delegation_id = $1 ORDER BY created_at DESC LIMIT 1', [d.id])).rows[0]
  if (!latest) throw new HttpError(409, 'Save the invoice details first.')
  const payment = await catchUpFeeTier(requireDb(), latest, (await loadSettings(requireDb())).fees)
  if (await splitsOutOfStep(d, payment)) throw new HttpError(409, 'The total has changed since the invoices were split. Update the invoice amounts in Payment, then download them again.')
  const parts = payment.invoice_splits?.length ?? 0
  const part = req.query.part === undefined ? null : Number(req.query.part)
  if (part !== null && !(parts && Number.isInteger(part) && part >= 1 && part <= parts)) throw new HttpError(404, parts ? `There are ${parts} invoices: choose one from 1 to ${parts}.` : 'This invoice is not split.')
  res.set('Content-Type', 'application/pdf').set('Content-Disposition', `inline; filename="${invoiceFilename(d, payment, part)}"`).send(await delegationInvoice(d, payment, part))
}))

app.post('/api/registration/delegations/:delegationId/teams', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  const result = await query(
    `INSERT INTO teams (delegation_id, name, code, contest_language, status) VALUES ($1, $2, $3, $4, 'draft') RETURNING *`,
    [req.params.delegationId, requiredString(req.body.name, 'Team name'), requiredString(req.body.code, 'Team code'), optionalString(req.body.contestLanguage)],
  )
  res.status(201).json({ team: camelizeRow(result.rows[0]) })
}))

app.patch('/api/registration/teams/:teamId', ...signedIn, childAccess('teams', 'teamId'), asyncHandler(async (req, res) => {
  const body = { ...req.body }
  if ('contestLanguage' in body) {
    const before = (await query('SELECT contest_language FROM teams WHERE id = $1', [req.params.teamId])).rows[0]
    await checkLanguageOpen(req, (optionalString(body.contestLanguage) ?? null) !== (before?.contest_language ?? null))
  }
  if ('contestLanguage' in body) body.status = optionalString(body.contestLanguage) ? 'ready' : 'draft'
  // Each team needs a name of its own (it is unique in the database); without this the answer was a bare 500.
  if ('name' in body) {
    body.name = optionalString(body.name)
    if (!body.name) throw new HttpError(400, 'Enter a name for this team.')
    if ((await query('SELECT 1 FROM teams WHERE delegation_id = $1 AND id <> $2 AND lower(name) = lower($3)', [req.delegationId, req.params.teamId, body.name])).rows.length) throw new HttpError(409, 'Your other team already has this name. Give each team a name of its own.')
  }
  const { sets, values } = buildUpdate(body, { name: 'name', contestLanguage: 'contest_language', status: 'status' })
  values.push(req.params.teamId)
  const result = await query(`UPDATE teams SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`, values)
  await insertAudit(requireDb(), { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'team_updated', entityType: 'team', entityId: req.params.teamId, details: { fields: Object.keys(req.body) } })
  res.json({ team: camelizeRow(result.rows[0]) })
}))

const memberFields = {
  teamId: 'team_id',
  role: 'role',
  observerCategory: 'observer_category',
  displayName: 'display_name',
  badgeName: 'badge_name',
  officialName: 'official_name',
  passportName: 'passport_name',
  passportNumber: 'passport_number',
  passportNationality: 'passport_nationality',
  idDocument: 'id_document',
  dateOfBirth: 'date_of_birth',
  diet: 'diet',
  photoConsent: 'photo_consent',
  genderForRoomAllocation: 'gender_for_room_allocation',
  examLanguage: 'exam_language',
  tshirtSize: 'tshirt_size',
  poloSize: 'polo_size',
  foodAllergyNotes: 'food_allergy_notes',
  medicalAccessibilityNotes: 'medical_accessibility_notes',
  emergencyContact: 'emergency_contact',
  emergencyContactPhone: 'emergency_contact_phone',
  roomTypePreference: 'room_type_preference',
  email: 'email',
  mobileWhatsapp: 'mobile_whatsapp',
  contestAccessNeeds: 'contest_access_needs',
  contestAccessNotes: 'contest_access_notes',
}

/**
 * People can only be added or edited once proof of payment is uploaded (Team Leader flow), except by admins. It stays
 * open if Finance returns the proof ("rejected" only follows an upload); submitting still needs a proof not returned.
 */
async function requirePeopleOpen(req, delegationId) {
  if (DELEGATION_ADMINS.includes(req.user.role)) return
  // Some delegations have it open from the start (the account the IOL committee reviews the site with), and so do
  // jury members and volunteers, who pay nothing unless they bring an observer or ask for a single room.
  const early = await query('SELECT people_open_early, kind FROM delegations WHERE id = $1', [delegationId])
  if (early.rows[0]?.people_open_early || early.rows[0]?.kind !== 'country') return
  if (!(await proofIsIn(requireDb(), delegationId))) throw new HttpError(409, 'People opens once the proof of payment is uploaded.')
}

/** Whether a proof of payment is in: with Finance, confirmed, or returned by Finance to be completed. */
async function proofIsIn(db, delegationId) {
  const result = await db.query(`SELECT 1 FROM payments WHERE delegation_id = $1 AND status IN ('awaiting_review', 'approved', 'rejected') LIMIT 1`, [delegationId])
  return result.rowCount > 0
}

/**
 * Renames a person's record; their badge and official names follow when they still matched the old name. `was` is the
 * name the first step had before this save: when it has not changed there, a name corrected in People since then stays
 * (meeting of 22 Dec 2026, when the display name began to follow the official name).
 */
async function renameMember(db, member, given, email, teamId = member.team_id, was = null) {
  const name = given === was && member.display_name ? member.display_name : given
  if (member.display_name === name && member.email === email && member.team_id === teamId) return
  await db.query(
    `UPDATE members SET display_name = $1, email = $3, team_id = $4,
       badge_name = CASE WHEN badge_name IS NULL OR badge_name = '' OR badge_name = display_name THEN $1 ELSE badge_name END,
       official_name = CASE WHEN official_name = '' OR official_name = display_name THEN $1 ELSE official_name END,
       updated_at = now() WHERE id = $2`,
    [name, member.id, email, teamId],
  )
}

/** The national representative's own Team Leader record: the one carrying the account's email. */
const isOwnLeader = (member, accountEmail) => member.role === 'team_leader' && Boolean(accountEmail) && String(member.email ?? '').toLowerCase() === String(accountEmail).toLowerCase()

/**
 * The Team Leaders from Team and observers. Since 21 Dec 2026 that is only the national representative, when they lead
 * a team (IOL Board: the other Team Leaders are added in People, after the payment). Their record, which carries the
 * account's email, follows the team they lead and goes when they lead none; it is renamed when their name changes, so
 * details entered in People stay. Names of the other Team Leaders, sent by pages from before then, are kept as before:
 * each team's record is renamed, or one is added.
 */
async function syncTeamLeaders(db, delegation, names, was = null) {
  const teams = (await db.query('SELECT id, name FROM teams WHERE delegation_id = $1 ORDER BY code', [delegation.id])).rows
  const leaders = (await db.query(`SELECT * FROM members WHERE delegation_id = $1 AND role = 'team_leader' ORDER BY created_at`, [delegation.id])).rows
  const own = leaders.find((l) => isOwnLeader(l, delegation.team_leader_email))
  const others = leaders.filter((l) => l !== own)
  const repTeam = teams[delegation.representative_team ?? -1]
  if (!repTeam) {
    if (own) await db.query('DELETE FROM members WHERE id = $1', [own.id])
  } else {
    const holder = others.find((l) => l.team_id === repTeam.id)
    if (holder) throw new HttpError(409, `${holder.display_name} is already the Team Leader of ${repTeam.name} in People. Remove them there first, or choose another answer.`)
    const name = names[delegation.representative_team] || delegation.national_representative_name
    if (own) await renameMember(db, own, name, own.email, repTeam.id, was)
    else {
      await db.query(
        `INSERT INTO members (delegation_id, team_id, role, display_name, badge_name, official_name, email, mobile_whatsapp) VALUES ($1, $2, 'team_leader', $3, $3, $3, $4, $5)`,
        [delegation.id, repTeam.id, name, delegation.team_leader_email, delegation.mobile_whatsapp ?? null],
      )
    }
  }
  const taken = new Set()
  for (const [i, name] of names.entries()) {
    if (!name || !teams[i] || teams[i] === repTeam) continue
    const leader = others.find((l) => !taken.has(l.id) && l.team_id === teams[i].id) ?? others.find((l) => !taken.has(l.id) && !l.team_id)
    if (leader) {
      taken.add(leader.id)
      await renameMember(db, leader, name, leader.email, teams[i].id)
    } else {
      await db.query(`INSERT INTO members (delegation_id, team_id, role, display_name, badge_name, official_name) VALUES ($1, $2, 'team_leader', $3, $3, $3)`, [delegation.id, teams[i].id, name])
    }
  }
}

/**
 * A jury member's or volunteer's own record, with the account's email. Since 1 Jan 2027 it is made when Your details is
 * first saved (POST members); pages from before then send the name with the first step, which makes or renames it here.
 */
async function syncSelf(db, delegation, name, was = null) {
  const self = (await db.query('SELECT * FROM members WHERE delegation_id = $1 AND role = $2 ORDER BY created_at LIMIT 1', [delegation.id, delegation.kind])).rows[0]
  if (self) await renameMember(db, self, name, delegation.team_leader_email, self.team_id, was)
  else {
    await db.query(
      'INSERT INTO members (delegation_id, role, display_name, badge_name, official_name, email, mobile_whatsapp) VALUES ($1, $2, $3, $3, $3, $4, $5)',
      [delegation.id, delegation.kind, name, delegation.team_leader_email, delegation.mobile_whatsapp ?? null],
    )
  }
}

/** Their registration and account go by the name in Your details: emails and the page header greet them by it. */
async function syncOwnName(db, delegationId) {
  await db.query(
    `WITH own AS (
       SELECT d.id, d.account_id, m.display_name FROM delegations d JOIN members m ON m.delegation_id = d.id AND m.role = d.kind
       WHERE d.id = $1 ORDER BY m.created_at LIMIT 1
     ), named AS (
       UPDATE delegations d SET national_representative_name = own.display_name, updated_at = now() FROM own
       WHERE d.id = own.id AND d.national_representative_name IS DISTINCT FROM own.display_name
     )
     UPDATE accounts a SET full_name = own.display_name, updated_at = now() FROM own WHERE a.id = own.account_id AND a.full_name IS DISTINCT FROM own.display_name`,
    [delegationId],
  )
}

const OWN_RECORD_EXISTS = 'Your details are saved already. Reload the page to see them.'

/**
 * People must match Team and observers, which set the fees (IOL Board, 16 Nov 2026): four contestants and one Team
 * Leader for each team, and the observers chosen there. Team Leaders are added here, after the payment (IOL Board, 21
 * Dec 2026), each with their team. The organisers can add more (special guests) from the back office, so these limits
 * are for the national representative.
 */
async function checkPlace(req, delegationId, role, teamId, memberId = null) {
  const d = (await query('SELECT number_of_teams, number_of_observers, kind FROM delegations WHERE id = $1', [delegationId])).rows[0]
  const others = (await query('SELECT role, team_id FROM members WHERE delegation_id = $1 AND id IS DISTINCT FROM $2', [delegationId, memberId])).rows
  const count = (test) => others.filter(test).length
  // Someone registering themselves has one record of their own, made when Your details is first saved. Staff cannot make
  // a second one either, nor one in a country's delegation.
  if (role === 'jury' || role === 'volunteer') {
    if (d.kind !== role) throw new HttpError(400, `Only a ${role === 'jury' ? 'jury member' : 'volunteer'} registering themselves has this record.`)
    if (count((m) => m.role === role)) throw new HttpError(409, OWN_RECORD_EXISTS)
  }
  if (isAdmin(req)) return
  if (role === 'team_leader') {
    if (d.kind !== 'country') throw new HttpError(400, 'Only country delegations have Team Leaders.')
    if (!teamId) throw new HttpError(400, 'Choose the team this Team Leader leads.')
    if (count((m) => m.role === 'team_leader' && m.team_id === teamId)) throw new HttpError(400, 'That team already has its Team Leader: each team has one. Choose the other team, or change the one already there.')
  }
  if (role === 'contestant') {
    if (d.kind !== 'country') throw new HttpError(400, 'Only country delegations bring contestants.')
    const places = 4 * d.number_of_teams
    if (count((m) => m.role === 'contestant') >= places) throw new HttpError(400, `Your ${d.number_of_teams === 1 ? 'team has' : 'two teams have'} ${places} contestant places, and all are taken.`)
    if (teamId && count((m) => m.role === 'contestant' && m.team_id === teamId) >= 4) throw new HttpError(400, d.number_of_teams === 1 ? 'Your team already has its four contestants.' : 'That team already has its four contestants. Put this contestant in your other team, or move someone out of that team first.')
  }
  if (role === 'observer' && d.kind !== 'country' && count((m) => m.role === 'observer') >= d.number_of_observers) {
    throw new HttpError(400, d.number_of_observers
      ? 'Your observer is saved already: a jury member brings one. To bring another, email the organisers.'
      : 'Tick “I am bringing an observer” in Your details first.')
  }
  if (role === 'observer' && count((m) => m.role === 'observer') >= d.number_of_observers) {
    throw new HttpError(400, d.number_of_observers
      ? `You chose ${d.number_of_observers === 1 ? 'one observer' : `${d.number_of_observers} observers`} in Team and observers, and ${d.number_of_observers === 1 ? 'they are' : 'all are'} already in People. To bring another, add one in Team and observers (before the proof of payment), or email the organisers.`
      : 'You chose no observers in Team and observers. Add one there first (before the proof of payment), or email the organisers.')
  }
}

/** Contest languages lock 10 weeks before the Olympiad (IOL Board, 16 Nov 2026); the organisers can still change them. */
async function checkLanguageOpen(req, changing) {
  if (!changing || isAdmin(req)) return
  const { event } = await loadSettings(requireDb())
  if (pastDay(event.languageLock)) throw new HttpError(409, `Contest languages could be changed until ${longDate(event.languageLock)}. To change one now, email the organisers.`)
}

/** Diets are ticked from a list; "No special diet" stands alone. */
function cleanDiet(value) {
  if (value === null) return []
  if (!Array.isArray(value) || value.some((v) => !DIET_OPTIONS.includes(v))) throw new HttpError(400, 'Choose food options from the list.')
  const diet = [...new Set(value)]
  if (diet.includes('No special diet') && diet.length > 1) throw new HttpError(400, '“No special diet” cannot be ticked with other food options.')
  return diet
}

/**
 * Single rooms are chosen once, in Team and observers: one yes or no per Team Leader and per observer. Each person's
 * record follows in order (the first Team Leader gets the first answer, the first observer the first observer answer),
 * so People shows the answer rather than asking again.
 */
async function syncSingleRooms(db, delegationId) {
  const d = (await db.query('SELECT single_rooms FROM delegations WHERE id = $1', [delegationId])).rows[0]
  if (!d) return
  // A jury member's or volunteer's own answer is kept where a Team Leader's would be. A Team Leader's answer is their
  // team's (the first team's is the first), as Team Leaders are added in People in any order (21 Dec 2026).
  const answers = { team_leader: d.single_rooms?.teamLeaders ?? [], observer: d.single_rooms?.observers ?? [] }
  const teams = (await db.query('SELECT id FROM teams WHERE delegation_id = $1 ORDER BY code', [delegationId])).rows.map((t) => t.id)
  const people = (await db.query(`SELECT id, role, team_id FROM members WHERE delegation_id = $1 AND role IN ('team_leader', 'observer', 'jury', 'volunteer') ORDER BY created_at`, [delegationId])).rows
  const seen = { team_leader: 0, observer: 0 }
  for (const person of people) {
    const kind = person.role === 'observer' ? 'observer' : 'team_leader'
    const answer = person.role === 'team_leader' ? answers.team_leader[teams.indexOf(person.team_id)] : answers[kind][seen[kind]++]
    const value = answer === undefined ? null : answer ? 'single' : 'shared'
    await db.query('UPDATE members SET room_type_preference = $1, updated_at = now() WHERE id = $2 AND room_type_preference IS DISTINCT FROM $1', [value, person.id])
  }
}

async function checkTeamBelongs(teamId, delegationId) {
  if (!teamId) return
  const ok = await query('SELECT 1 FROM teams WHERE id = $1 AND delegation_id = $2', [teamId, delegationId])
  if (!ok.rowCount) throw new HttpError(400, 'That team belongs to another delegation.')
}

/** The member names that are printed (badges, consent forms, certificates) must be printable. */
function checkPrintedNames(body) {
  for (const [key, label] of [['badgeName', 'Badge name'], ['officialName', 'Official name'], ['passportName', 'Passport or ID card name']]) requirePrintable(body[key], label)
}

// Each person's text fields (recheck of 1 Dec 2026): text only, trimmed, of a sensible length; the choices from their
// lists; a date of birth that can be real; an email that looks like one. Odd values were saved as they came, and a date
// like 31/12/2000 gave a server error.
const MEMBER_TEXT = {
  displayName: ['Display name', 200], badgeName: ['Badge name', 60], officialName: ['Official name', 200], passportName: ['Passport or ID card name', 200],
  passportNumber: ['Passport or ID card number', 40], passportNationality: ['Nationality (country)', 100], observerCategory: ['Observer category', 100],
  genderForRoomAllocation: ['Gender for room allocation', 100], examLanguage: ['Contest language', 100], tshirtSize: ['T-shirt size', 10], poloSize: ['Polo shirt size', 10],
  foodAllergyNotes: ['Food details', 2000], medicalAccessibilityNotes: ['Medical or accessibility notes', 4000], emergencyContact: ['Emergency contact name', 500], emergencyContactPhone: ['Emergency contact phone', 40],
  email: ['Email', 254], mobileWhatsapp: ['Phone (WhatsApp)', 40], contestAccessNotes: ['Contest accessibility details', 2000],
}
const MEMBER_CHOICES = {
  genderForRoomAllocation: ['Female', 'Male', 'Non-binary', 'Prefer to discuss with the organisers'],
  tshirtSize: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'], poloSize: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'],
}
const requirePhone = (value, label) => {
  const phone = cleanPhone(value)
  if (!phone) throw new HttpError(400, `${label}: this is not a full phone number. Choose the country, then enter the whole number, for example +66 81 234 5678.`)
  return phone
}

function cleanMemberFields(body) {
  for (const [key, [label, max]] of Object.entries(MEMBER_TEXT)) {
    if (!(key in body) || body[key] === null) continue
    if (typeof body[key] === 'number') body[key] = String(body[key])
    if (typeof body[key] !== 'string') throw new HttpError(400, `${label}: write it as text.`)
    body[key] = body[key].trim()
    if (body[key].length > max) throw new HttpError(400, `${label}: at most ${max} characters.`)
    if (body[key] && MEMBER_CHOICES[key] && !MEMBER_CHOICES[key].includes(body[key])) throw new HttpError(400, `${label}: choose one from the list.`)
  }
  if (body.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) throw new HttpError(400, 'Email: enter an address like name@example.org.')
  // A phone number someone can call from Thailand: digits, with spaces, dashes, brackets or a leading + (17 Dec 2026).
  const phoneLike = (value) => /^[0-9 ()+.-]+$/.test(value) && value.replace(/\D/g, '').length >= 7
  if (body.emergencyContactPhone && !phoneLike(body.emergencyContactPhone)) {
    throw new HttpError(400, 'Emergency contact phone: enter the number with its country code, for example +66 81 234 5678.')
  }
  // The phone for the IOL 2027 WhatsApp groups (IOL Board, 21 Dec 2026): a full number of its country, stored in one
  // format (server/phone.js).
  if (body.mobileWhatsapp) body.mobileWhatsapp = requirePhone(body.mobileWhatsapp, 'Phone (WhatsApp)')
  // Contest accessibility (IOL Board, 21 Dec 2026): yes or no, and the details only with yes.
  if ('contestAccessNeeds' in body && body.contestAccessNeeds !== null && typeof body.contestAccessNeeds !== 'boolean') throw new HttpError(400, 'Contest accessibility: answer yes or no.')
  if (body.contestAccessNeeds === false) body.contestAccessNotes = null
  if ('dateOfBirth' in body && body.dateOfBirth !== null && body.dateOfBirth !== '') {
    const day = body.dateOfBirth
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
    if (typeof day !== 'string' || !isDate(day)) throw new HttpError(400, 'Date of birth: choose the date in the calendar (day, month and year).')
    if (day > today) throw new HttpError(400, 'Date of birth: the date cannot be in the future.')
    if (day < '1920-01-01') throw new HttpError(400, 'Date of birth: check the year.')
  }
}

/** The age rules for a role (IOL Board, 21 Dec 2026), checked when a date of birth or a role is saved. */
function checkAge(role, dateOfBirth) {
  const problem = ageProblem(role, dateOfBirth)
  if (problem) throw new HttpError(400, problem.message)
}

/**
 * After the People deadline only the organisers change people's details (the user, 1 Dec 2026): countries may pay by
 * 30 April and choose their contestants later, until the deadline; a late country emails and the organisers make the
 * change from the back office. Consent forms stay open, as signatures can come late.
 */
async function requireBeforePeopleDeadline(req) {
  if (isAdmin(req)) return
  const { event } = await loadSettings(requireDb())
  if (pastDay(event.peopleDeadline)) throw new HttpError(409, `People’s details could be changed until ${longDate(event.peopleDeadline)}. To change them now, email the organisers at iol2027.th@gmail.com.`)
}

/**
 * Thai nationals may give their Thai ID card instead of a passport (the professor, 30 Nov 2026): the name and number on
 * the card go in the passport name and number, and the nationality is Thailand. The rules are in server/identity.js.
 * `before`: the person as saved, whose number is checked again when the document changes.
 */
function cleanIdDocument(body, before = {}) {
  if ('idDocument' in body && !['passport', 'thai_id'].includes(body.idDocument)) throw new HttpError(400, 'Choose a passport or a Thai ID card.')
  const was = before.id_document ?? 'passport'
  const now = body.idDocument ?? was
  if (now === 'thai_id') body.passportNationality = 'Thailand'
  else if (body.passportNationality) {
    const country = cleanNationality(body.passportNationality)
    if (!country) throw new HttpError(400, 'Nationality: choose the country from the list.')
    body.passportNationality = country
  }
  // A number left from the other document is not this one's.
  const number = 'passportNumber' in body ? body.passportNumber : now !== was ? before.passport_number : null
  if (!number) return
  const checked = now === 'thai_id' ? checkThaiId(number) : checkPassportNumber(number)
  if (checked.problem) throw new HttpError(400, checked.problem)
  body.passportNumber = checked.number
}

app.post('/api/registration/delegations/:delegationId/members', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  await requirePeopleOpen(req, req.params.delegationId)
  await requireBeforePeopleDeadline(req)
  // With no role given: a contestant for a country, and an observer for a jury member, the only person they can add.
  const kind = req.body.role ? null : (await query('SELECT kind FROM delegations WHERE id = $1', [req.params.delegationId])).rows[0]?.kind
  const body = { ...req.body, role: normalizeRole(req.body.role || (kind && kind !== 'country' ? 'observer' : 'contestant')) }
  delete body.roomTypePreference // set from Team and observers (syncSingleRooms)
  await checkTeamBelongs(body.teamId, req.params.delegationId)
  await checkPlace(req, req.params.delegationId, body.role, body.teamId)
  // Their own record carries the address they sign in with.
  const own = ['jury', 'volunteer'].includes(body.role)
  if (own) body.email = (await query('SELECT team_leader_email FROM delegations WHERE id = $1', [req.params.delegationId])).rows[0].team_leader_email
  await checkLanguageOpen(req, Boolean(optionalString(body.examLanguage)))
  if ('diet' in body) body.diet = cleanDiet(body.diet)
  cleanMemberFields(body)
  cleanIdDocument(body)
  checkPrintedNames(body)
  checkAge(body.role, body.dateOfBirth)
  if ('photoConsent' in body && body.photoConsent !== null && typeof body.photoConsent !== 'boolean') throw new HttpError(400, 'Answer yes or no to photo and video consent.')
  // The display name is the official name unless another is given (meeting of 22 Dec 2026).
  if (!optionalString(body.displayName) && optionalString(body.officialName)) body.displayName = body.officialName
  requiredString(body.displayName, 'Official name')
  const entries = Object.entries(memberFields).filter(([key]) => key in body)
  const columns = ['delegation_id', ...entries.map(([, column]) => column)]
  const values = [req.params.delegationId, ...entries.map(([key]) => (body[key] === '' ? null : body[key]))]
  const result = await query(
    `INSERT INTO members (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})
     ${own ? `ON CONFLICT (delegation_id) WHERE role IN ('jury', 'volunteer') DO NOTHING` : ''} RETURNING *`,
    values,
  )
  if (!result.rowCount) throw new HttpError(409, OWN_RECORD_EXISTS) // saved twice at the same moment
  await syncSingleRooms(requireDb(), req.params.delegationId)
  if (own) await syncOwnName(requireDb(), req.params.delegationId)
  await insertAudit(requireDb(), { actorAccountId: req.user.id, delegationId: req.params.delegationId, eventType: 'member_added', entityType: 'member', entityId: result.rows[0].id })
  await consentFormsWhenReady(req.params.delegationId)
  res.status(201).json({ member: camelizeRow((await query('SELECT * FROM members WHERE id = $1', [result.rows[0].id])).rows[0]) })
}))

app.patch('/api/registration/members/:memberId', ...signedIn, childAccess('members', 'memberId'), asyncHandler(async (req, res) => {
  await requirePeopleOpen(req, req.delegationId)
  await requireBeforePeopleDeadline(req)
  const body = { ...req.body }
  delete body.roomTypePreference // set from Team and observers (syncSingleRooms)
  const before = (await query(
    'SELECT m.role, m.team_id, m.exam_language, m.id_document, m.passport_number, m.email, m.date_of_birth, d.team_leader_email FROM members m JOIN delegations d ON d.id = m.delegation_id WHERE m.id = $1',
    [req.params.memberId],
  )).rows[0]
  // The national representative's own Team Leader record comes from Team and observers, which sets their role and team;
  // a jury member's or volunteer's own record is always theirs. Other Team Leaders are added in People (21 Dec 2026) and
  // change here.
  const fromSetup = isOwnLeader(before, before.team_leader_email) || ['jury', 'volunteer'].includes(before.role)
  if (fromSetup && !isAdmin(req)) {
    if (body.role && normalizeRole(body.role) !== before.role) throw new HttpError(400, before.role === 'team_leader' ? 'You lead this team, as chosen in Team and observers. Change it there.' : 'Your own record stays as it is.')
    delete body.role
    delete body.teamId
  }
  if (body.role) body.role = normalizeRole(body.role)
  await checkTeamBelongs(body.teamId, req.delegationId)
  const role = body.role ?? before.role
  const teamId = 'teamId' in body ? body.teamId : before.team_id
  if (role !== before.role || (['contestant', 'team_leader'].includes(role) && (teamId ?? null) !== (before.team_id ?? null) && (teamId || role === 'team_leader'))) {
    await checkPlace(req, req.delegationId, role, teamId, req.params.memberId)
  }
  if ('examLanguage' in body) await checkLanguageOpen(req, (optionalString(body.examLanguage) ?? null) !== (before.exam_language ?? null))
  if ('diet' in body) body.diet = cleanDiet(body.diet)
  cleanMemberFields(body)
  cleanIdDocument(body, before)
  checkPrintedNames(body)
  // Everyone keeps a name, whatever else is cleared.
  if ('displayName' in body) body.displayName = requiredString(optionalString(body.displayName) ?? body.officialName, 'Official name')
  if ('dateOfBirth' in body || role !== before.role) checkAge(role, 'dateOfBirth' in body ? body.dateOfBirth : before.date_of_birth)
  if ('photoConsent' in body && body.photoConsent !== null && typeof body.photoConsent !== 'boolean') throw new HttpError(400, 'Answer yes or no to photo and video consent.')
  const { sets, values } = buildUpdate(body, memberFields)
  values.push(req.params.memberId)
  await query(`UPDATE members SET ${sets.join(', ')} WHERE id = $${values.length}`, values)
  if (body.role) await syncSingleRooms(requireDb(), req.delegationId)
  if (['jury', 'volunteer'].includes(role)) await syncOwnName(requireDb(), req.delegationId)
  await insertAudit(requireDb(), { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'member_updated', entityType: 'member', entityId: req.params.memberId, details: { fields: Object.keys(req.body) } })
  await consentFormsWhenReady(req.delegationId)
  res.json({ member: camelizeRow((await query('SELECT * FROM members WHERE id = $1', [req.params.memberId])).rows[0]) })
}))

app.delete('/api/registration/members/:memberId', ...signedIn, childAccess('members', 'memberId'), asyncHandler(async (req, res) => {
  // As adding and editing are (recheck of 1 Dec 2026): no one is removed while People is still closed.
  await requirePeopleOpen(req, req.delegationId)
  await requireBeforePeopleDeadline(req)
  const gone = (await query('SELECT m.role, m.email, d.team_leader_email, d.kind FROM members m JOIN delegations d ON d.id = m.delegation_id WHERE m.id = $1', [req.params.memberId])).rows[0]
  if (!isAdmin(req) && gone && isOwnLeader(gone, gone.team_leader_email)) throw new HttpError(400, 'This is you, as a Team Leader. To stop leading the team, change your answer in Team and observers.')
  if (!isAdmin(req) && ['jury', 'volunteer'].includes(gone?.role)) throw new HttpError(400, 'Your own record cannot be removed.')
  const files = await withTransaction(async (client) => {
    // Their photo and signed consent form go with them, out of storage too: personal data nobody needs any more, and a
    // form left without its person would read as one file holding several people's forms.
    const theirs = (await client.query(`DELETE FROM attachments WHERE member_id = $1 AND kind IN ('photo', 'consent_form', 'guardian_consent') RETURNING stored_path`, [req.params.memberId])).rows
    const trips = gone?.kind === 'country' ? [] : (await client.query('SELECT travel_record_id FROM travel_record_people WHERE member_id = $1', [req.params.memberId])).rows.map((t) => t.travel_record_id)
    await client.query('DELETE FROM members WHERE id = $1', [req.params.memberId])
    // A jury member's observer on a flight of their own: with them gone, nobody is left on it (1 Jan 2027).
    if (trips.length) await client.query('DELETE FROM travel_records t WHERE t.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM travel_record_people p WHERE p.travel_record_id = t.id)', [trips])
    await syncSingleRooms(client, req.delegationId)
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'member_removed', entityType: 'member', entityId: req.params.memberId })
    return theirs
  })
  for (const file of files) await removeUpload(file.stored_path).catch((error) => console.error('file of a removed person not removed', error.message))
  res.status(204).end()
}))

// A jury member's or volunteer's photo, cropped in the portal to one frame (4:5, JPEG or PNG). A new one replaces the old.
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => (['image/jpeg', 'image/png'].includes(file.mimetype) ? callback(null, true) : callback(new HttpError(400, 'The photo must be a JPG or PNG.'))),
})
app.post('/api/registration/members/:memberId/photo', ...signedIn, childAccess('members', 'memberId'), photoUpload.single('photo'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a photo to upload.')
  await requireBeforePeopleDeadline(req)
  checkFiles([req.file], 'JPG or PNG photo')
  const storedPath = await saveUpload(`${req.delegationId}/photo-${req.params.memberId}-${crypto.randomUUID()}${req.file.mimetype === 'image/png' ? '.png' : '.jpg'}`, req.file)
  let replaced = []
  const attachment = await withTransaction(async (client) => {
    replaced = (await client.query(`DELETE FROM attachments WHERE member_id = $1 AND kind = 'photo' RETURNING stored_path`, [req.params.memberId])).rows
    const row = (await client.query(
      `INSERT INTO attachments (delegation_id, member_id, kind, original_filename, stored_path, mime_type, size_bytes, uploaded_by_account_id)
       VALUES ($1, $2, 'photo', $3, $4, $5, $6, $7)
       RETURNING id, delegation_id, member_id, kind, original_filename, mime_type, size_bytes, created_at`,
      [req.delegationId, req.params.memberId, req.file.originalname || 'photo.jpg', storedPath, req.file.mimetype, req.file.size, req.user.id],
    )).rows[0]
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'photo_uploaded', entityType: 'member', entityId: req.params.memberId })
    return row
  })
  // The photo they no longer want kept goes for good. One already on the website is a copy of its own (people-pages.js).
  for (const old of replaced) await removeUpload(old.stored_path).catch((error) => console.error('old photo not removed', error.message))
  res.status(201).json({ attachment: camelizeRow(attachment) })
}))

app.post('/api/registration/members/:memberId/guardian-consent', ...signedIn, childAccess('members', 'memberId'), upload.single('consent'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose the signed consent form to upload.')
  checkFiles([req.file])
  const extension = path.extname(req.file.originalname).toLowerCase() || '.bin'
  const storedPath = await saveUpload(`${req.delegationId}/guardian-${req.params.memberId}-${crypto.randomUUID()}${extension}`, req.file)
  const attachment = await withTransaction(async (client) => {
    const row = (await client.query(
      `INSERT INTO attachments (delegation_id, member_id, kind, original_filename, stored_path, mime_type, size_bytes, uploaded_by_account_id)
       VALUES ($1, $2, 'guardian_consent', $3, $4, $5, $6, $7)
       RETURNING id, delegation_id, member_id, kind, original_filename, mime_type, size_bytes, created_at`,
      [req.delegationId, req.params.memberId, req.file.originalname, storedPath, req.file.mimetype, req.file.size, req.user.id],
    )).rows[0]
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'guardian_consent_uploaded', entityType: 'member', entityId: req.params.memberId })
    return row
  })
  res.status(201).json({ attachment: camelizeRow(attachment) })
}))

// ── Consent forms (meeting of 24 Nov 2026) ───────────────────────────────────────────────────────────────────────────
// The national representative gets everyone's form (by email once People is complete, and here to download), has them
// signed, uploads the signed forms (one file for everyone or several) and ticks for each person whether they consent.
// The organisers go by the ticks and keep the files as evidence; nobody reads the files.
const consentCountry = (d) => (d.kind === 'jury' ? 'IOL 2027 jury' : d.kind === 'volunteer' ? 'IOL 2027 volunteers' : d.country_territory)
const MAX_CONSENT_FILES = 30
// Files of up to 10 MB are held in memory during an upload, and the API has 512 MB: at most 10 in one upload.
const MAX_CONSENT_FILES_AT_ONCE = 10

app.get('/api/registration/members/:memberId/consent-form', ...signedIn, childAccess('members', 'memberId', 'read'), asyncHandler(async (req, res) => {
  const member = (await query('SELECT * FROM members WHERE id = $1', [req.params.memberId])).rows[0]
  const d = (await query('SELECT kind, country_territory FROM delegations WHERE id = $1', [member.delegation_id])).rows[0]
  if (!consentFormKind(member)) throw new HttpError(409, `Enter ${member.display_name}’s date of birth in People first: it decides which form they sign.`)
  const pdf = await consentPdf(member, consentCountry(d))
  res.set('Content-Type', 'application/pdf')
  res.set('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${consentFileName(member, consentCountry(d))}"`)
  res.send(pdf)
}))

// Everyone's forms in one ZIP (review of 27 Nov 2026: eleven separate downloads otherwise).
// The emails this registration was sent, for "Emails we sent you" and "Since your last visit" in the portal (29 Nov
// 2026). Only those to the registration itself: not Finance's alerts, and not codes (verification, passwords).
const PORTAL_EMAILS = ['payment_proof_received', 'payment_proof_returned', 'payment_confirmed', 'registration_submitted', 'consent_forms',
  'consent_forms_again', 'badges_issued', 'badges_updated', 'pickup_schedule', 'reminder_early_bird', 'reminder_registration_end',
  'reminder_people', 'reminder_travel', 'reminder_languages']
// What someone else did (or the reminders did) rather than the representative: these are news on the next visit.
const NEWS_EMAILS = ['payment_proof_returned', 'payment_confirmed', 'consent_forms', 'badges_issued', 'badges_updated', 'pickup_schedule',
  'reminder_early_bird', 'reminder_registration_end', 'reminder_people', 'reminder_travel', 'reminder_languages']

app.get('/api/registration/delegations/:delegationId/emails', ...signedIn, delegationAccess('read'), asyncHandler(async (req, res) => {
  const d = (await query('SELECT account_id, emails_seen_at FROM delegations WHERE id = $1', [req.params.delegationId])).rows[0]
  const emails = (await query(
    `SELECT id, purpose, subject, recipient_email, status, coalesce(sent_at, created_at) AS sent_at FROM email_deliveries
     WHERE delegation_id = $1 AND purpose = ANY($2) AND (status <> 'skipped' OR $3) ORDER BY created_at DESC LIMIT 50`,
    // On a test server with sending switched off, the emails that would have gone are listed too, so this can be tried.
    [req.params.delegationId, PORTAL_EMAILS, exposeDevCodes])).rows
  // News only for the registration's own account, and only from its second visit on (the first visit has seen nothing yet).
  const own = d.account_id === req.user.id
  const news = own && d.emails_seen_at ? emails.filter((e) => NEWS_EMAILS.includes(e.purpose) && new Date(e.sent_at) > new Date(d.emails_seen_at)) : []
  res.json({ emails: camelizeRows(emails), news: camelizeRows(news), seenAt: d.emails_seen_at })
}))

// The registration's own account has opened the portal: what was sent until now is no longer news.
app.post('/api/registration/delegations/:delegationId/emails/seen', ...signedIn, delegationAccess('read'), asyncHandler(async (req, res) => {
  await query('UPDATE delegations SET emails_seen_at = now() WHERE id = $1 AND account_id = $2', [req.params.delegationId, req.user.id])
  res.status(204).end()
}))

app.get('/api/registration/delegations/:delegationId/consent-forms.zip', ...signedIn, delegationAccess('read'), asyncHandler(async (req, res) => {
  const { d, attachments } = await consentAttachments(req.params.delegationId)
  if (!attachments.length) throw new HttpError(409, 'No form is ready yet: each person’s date of birth decides which form they sign.')
  const name = `IOL2027-Consent-forms_${String(consentCountry(d)).normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'registration'}.zip`
  res.set('Content-Type', 'application/zip')
  res.set('Content-Disposition', `attachment; filename="${name}"`)
  res.send(zipStore(attachments.map((a) => ({ name: a.filename, content: a.content }))))
}))

/** Everyone's forms as email attachments; people whose date of birth is not in yet are left out. */
async function consentAttachments(delegationId) {
  const d = (await query('SELECT * FROM delegations WHERE id = $1', [delegationId])).rows[0]
  const members = (await query(`SELECT * FROM members WHERE delegation_id = $1 ORDER BY CASE role WHEN 'team_leader' THEN 0 WHEN 'contestant' THEN 1 ELSE 2 END, created_at`, [delegationId])).rows
  const people = []
  const attachments = []
  for (const member of members) {
    const form = consentFormKind(member)
    if (!form) continue
    people.push({ name: member.display_name, form })
    attachments.push({ filename: consentFileName(member, consentCountry(d)), content: await consentPdf(member, consentCountry(d)), contentType: 'application/pdf' })
  }
  return { d, people, attachments }
}

async function emailConsentForms(delegationId, again = false) {
  const { d, people, attachments } = await consentAttachments(delegationId)
  if (!people.length) throw new HttpError(409, d.kind === 'country'
    ? 'Enter everyone’s date of birth in People first: it decides which form each person signs.'
    : 'Enter your date of birth in Your details first: the form is filled in from there.')
  if (again) await query('UPDATE delegations SET consent_forms_emailed_at = now() WHERE id = $1', [delegationId])
  await sendEmail({
    pool: requireDb(), to: d.team_leader_email, purpose: again ? 'consent_forms_again' : 'consent_forms', delegationId, retry: true, attachments,
    ...buildConsentFormsEmail({ fullName: d.national_representative_name, countryTerritory: consentCountry(d), people, url: `${portalUrl}/?step=consent`, again, kind: d.kind }),
  })
  return people.length
}

/** Once every person in People is complete, their forms go out by themselves, once. */
async function emailConsentFormsWhenReady(delegationId) {
  const d = (await query('SELECT * FROM delegations WHERE id = $1', [delegationId])).rows[0]
  if (!d || d.consent_forms_emailed_at) return
  const members = (await query('SELECT * FROM members WHERE delegation_id = $1', [delegationId])).rows
  const expected = d.kind === 'country' ? 5 * d.number_of_teams + d.number_of_observers : 1 + d.number_of_observers
  if (members.length < expected || members.some((m) => missingMemberDetails(m).length)) return
  // Two saves close together must not both send it: the first to mark the registration sends.
  const claimed = await query('UPDATE delegations SET consent_forms_emailed_at = now() WHERE id = $1 AND consent_forms_emailed_at IS NULL RETURNING id', [delegationId])
  if (!claimed.rowCount) return
  try { await emailConsentForms(delegationId) } catch (error) {
    await query('UPDATE delegations SET consent_forms_emailed_at = NULL WHERE id = $1', [delegationId])
    throw error
  }
}
// Awaited by the saves that call it, so Cloud Run does not throttle or stop it once the response is out (release check,
// 29 Nov 2026). It sends once per registration, when the last person's details are complete.
const consentFormsWhenReady = (delegationId) => emailConsentFormsWhenReady(delegationId).catch((e) => console.error(`consent forms: ${e.message}`))

app.post('/api/registration/delegations/:delegationId/consent-forms/email', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  const sent = await emailConsentForms(req.params.delegationId, true)
  res.json({ sent, emailedAt: (await query('SELECT consent_forms_emailed_at FROM delegations WHERE id = $1', [req.params.delegationId])).rows[0].consent_forms_emailed_at })
}))

// Whether each person consents, as on their signed form: { answers: [{ memberId, consents: true | false | null }] }.
app.put('/api/registration/delegations/:delegationId/consents', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  await requirePeopleOpen(req, req.params.delegationId)
  const answers = req.body?.answers
  if (!Array.isArray(answers) || answers.some((a) => typeof a?.memberId !== 'string' || (a.consents !== null && typeof a.consents !== 'boolean'))) {
    throw new HttpError(400, 'Tick, for each person, whether they consent or not.')
  }
  await withTransaction(async (client) => {
    for (const { memberId, consents } of answers) {
      const updated = await client.query('UPDATE members SET photo_consent = $1, updated_at = now() WHERE id = $2 AND delegation_id = $3', [consents, memberId, req.params.delegationId])
      if (!updated.rowCount) throw new HttpError(400, 'A person in this list belongs to another registration.')
    }
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.params.delegationId, eventType: 'consents_saved', entityType: 'delegation', entityId: req.params.delegationId, details: { answers: answers.length } })
  })
  // A badge that was waiting for its tick is made now; the Team Leader's update email follows in the morning run.
  await sendBadgesIfSettled(req.params.delegationId).catch((e) => console.error(e.message))
  res.json({ members: camelizeRows((await query('SELECT id, photo_consent FROM members WHERE delegation_id = $1', [req.params.delegationId])).rows) })
}))

// The signed forms: one PDF for everyone, or a file for each person, or photos of printed forms. Each upload adds to them.
app.post('/api/registration/delegations/:delegationId/consent-files', ...signedIn, delegationAccess('write'), upload.array('files', MAX_CONSENT_FILES_AT_ONCE), asyncHandler(async (req, res) => {
  await requirePeopleOpen(req, req.params.delegationId)
  const files = req.files ?? []
  if (!files.length) throw new HttpError(400, 'Choose the signed consent forms to upload.')
  checkFiles(files)
  // A file for one person, uploaded on their row (testers' feedback, 14 Dec 2026), or forms for several people at once.
  const memberId = optionalString(req.body.memberId)
  if (memberId) {
    if (!UUID.test(memberId) || !(await query('SELECT 1 FROM members WHERE id = $1 AND delegation_id = $2', [memberId, req.params.delegationId])).rowCount) throw new HttpError(400, 'That person belongs to another delegation.')
    if (files.length > 1) throw new HttpError(400, 'Upload one file for each person, or put several forms in one PDF.')
  }
  const already = (await query(`SELECT count(*)::int AS n FROM attachments WHERE delegation_id = $1 AND kind = 'consent_form'`, [req.params.delegationId])).rows[0].n
  if (already + files.length > MAX_CONSENT_FILES) throw new HttpError(400, `Up to ${MAX_CONSENT_FILES} files. Put several forms in one PDF, or remove files you no longer need.`)
  const stored = []
  for (const file of files) stored.push(await saveUpload(`${req.params.delegationId}/consent-${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase() || '.bin'}`, file))
  const attachments = await withTransaction(async (client) => {
    const rows = []
    for (const [i, file] of files.entries()) {
      rows.push((await client.query(
        `INSERT INTO attachments (delegation_id, member_id, kind, original_filename, stored_path, mime_type, size_bytes, uploaded_by_account_id)
         VALUES ($1, $7, 'consent_form', $2, $3, $4, $5, $6)
         RETURNING id, delegation_id, member_id, kind, original_filename, mime_type, size_bytes, created_at`,
        [req.params.delegationId, file.originalname, stored[i], file.mimetype, file.size, req.user.id, memberId],
      )).rows[0])
    }
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.params.delegationId, eventType: 'consent_forms_uploaded', entityType: 'delegation', entityId: req.params.delegationId, details: { originalFilenames: files.map((f) => f.originalname), ...(memberId ? { memberId } : {}) } })
    return rows
  })
  res.status(201).json({ attachments: camelizeRows(attachments) })
}))

// A signed form uploaded by mistake. Once the registration is submitted, one file must stay.
app.delete('/api/registration/attachments/:attachmentId/consent', ...signedIn, asyncHandler(async (req, res) => {
  const attachment = (await query(`SELECT * FROM attachments WHERE id = $1 AND kind = 'consent_form'`, [req.params.attachmentId])).rows[0]
  if (!attachment) throw new HttpError(404, 'File not found.')
  await authorizeDelegation(req, attachment.delegation_id, 'write')
  await requirePeopleOpen(req, attachment.delegation_id)
  const d = (await query('SELECT registration_status FROM delegations WHERE id = $1', [attachment.delegation_id])).rows[0]
  const others = (await query(`SELECT count(*)::int AS n FROM attachments WHERE delegation_id = $1 AND kind = 'consent_form' AND id <> $2`, [attachment.delegation_id, attachment.id])).rows[0].n
  if (d.registration_status !== 'draft' && !others) throw new HttpError(409, 'Your registration has been submitted, so one file of signed forms must stay. Upload the right one first, then remove this one.')
  // Signed forms carry personal data (often a minor's and a parent's), so a removed one leaves storage too (release check, 29 Nov 2026).
  await withTransaction(async (client) => {
    await client.query('DELETE FROM attachments WHERE id = $1', [attachment.id])
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: attachment.delegation_id, eventType: 'consent_form_removed', entityType: 'attachment', entityId: attachment.id, details: { originalFilename: attachment.original_filename } })
  })
  await removeUpload(attachment.stored_path).catch((e) => console.error(`consent form file not removed: ${e.message}`))
  res.json({ ok: true })
}))

/**
 * No one leaves before they arrive (recheck of 30 Nov 2026): a departure dated before the same person's arrival made
 * their hotel nights and the pickup plans wrong. Run inside the trip's transaction, after its people are set.
 */
async function checkTripOrder(db, delegationId) {
  const wrong = (await db.query(
    `SELECT m.display_name, a.local_date AS arrives, d.local_date AS leaves
       FROM members m
       JOIN travel_record_people ap ON ap.member_id = m.id JOIN travel_records a ON a.id = ap.travel_record_id AND a.direction = 'arrival'
       JOIN travel_record_people dp ON dp.member_id = m.id JOIN travel_records d ON d.id = dp.travel_record_id AND d.direction = 'departure'
      WHERE m.delegation_id = $1 AND a.local_date IS NOT NULL AND d.local_date IS NOT NULL
        AND (d.local_date < a.local_date OR (d.local_date = a.local_date AND d.local_time IS NOT NULL AND a.local_time IS NOT NULL AND d.local_time <= a.local_time))`,
    [delegationId],
  )).rows
  if (wrong.length) {
    const first = wrong[0]
    throw new HttpError(400, `${wrong.map((w) => w.display_name).join(', ')} would leave before arriving: arrival on ${longDate(first.arrives)}, departure on ${longDate(first.leaves)}. Check the dates and times.`)
  }
}

async function setTripPeople(db, travelRecordId, delegationId, peopleIds) {
  if (!Array.isArray(peopleIds)) return
  // Each person arrives once and leaves once: someone already on another trip that way is taken off it first.
  const clash = (await db.query(
    `SELECT DISTINCT m.display_name, tr.direction FROM travel_record_people trp
     JOIN travel_records tr ON tr.id = trp.travel_record_id JOIN members m ON m.id = trp.member_id
     WHERE tr.delegation_id = $1 AND tr.id <> $2 AND trp.member_id = ANY($3)
       AND tr.direction = (SELECT direction FROM travel_records WHERE id = $2)`,
    [delegationId, travelRecordId, peopleIds],
  )).rows
  if (clash.length) {
    const names = clash.map((c) => c.display_name)
    throw new HttpError(400, `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} already on another ${clash[0].direction}. Take ${names.length === 1 ? 'them' : 'them'} off that one first: each person has one arrival and one departure.`)
  }
  await db.query('DELETE FROM travel_record_people WHERE travel_record_id = $1', [travelRecordId])
  for (const memberId of peopleIds) {
    const own = await db.query('SELECT 1 FROM members WHERE id = $1 AND delegation_id = $2', [memberId, delegationId])
    if (!own.rowCount) throw new HttpError(400, 'A person on this trip belongs to another delegation.')
    await db.query('INSERT INTO travel_record_people (travel_record_id, member_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [travelRecordId, memberId])
  }
  // Someone on a trip is travelling, whatever was ticked before.
  await db.query('UPDATE members SET lives_in_thailand = false, updated_at = now() WHERE id = ANY($1) AND lives_in_thailand', [peopleIds])
}

/** After the travel deadline only the organisers change how someone travels. */
async function requireTravelOpen(req, event) {
  const { travelDeadline } = event ?? (await loadSettings(requireDb())).event
  if (!isAdmin(req) && pastDay(travelDeadline)) throw new HttpError(409, `Travel details could be changed until ${longDate(travelDeadline)}. To change a flight now, email the organisers.`)
}

/**
 * Checks a trip: after the travel deadline only the organisers change flights; airport pickup and drop-off are from
 * Suvarnabhumi or Don Mueang only (anyone else makes their own way); dates fall around the programme.
 */
async function checkTrip(req, body, existing = null) {
  const { event } = await loadSettings(requireDb())
  await requireTravelOpen(req, event)
  const transport = body.transport ?? existing?.transport ?? 'organisers'
  if (!['organisers', 'own'].includes(transport)) throw new HttpError(400, 'Choose airport pickup, or your own way to the hotel.')
  const point = 'travelPoint' in body ? optionalString(body.travelPoint) : existing?.travel_point
  if (transport === 'organisers' && point && !AIRPORTS.includes(point)) throw new HttpError(400, 'Airport pickup and drop-off are from Suvarnabhumi (BKK) or Don Mueang (DMK) only. Choose one of them, or say you will make your own way.')
  const date = optionalString(body.localDate)
  if (date && !isDate(date)) throw new HttpError(400, 'Choose the date in the calendar (day, month and year).')
  const time = optionalString(body.localTime)
  if (time && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) throw new HttpError(400, 'Enter the time as hours and minutes, such as 09:30 or 21:05.')
  for (const [key, label, max] of [['flightServiceNumber', 'Flight or service number', 40], ['terminal', 'Terminal', 40]]) {
    if (key in body && body[key] !== null && (typeof body[key] !== 'string' || body[key].length > max)) throw new HttpError(400, `${label}: at most ${max} characters.`)
  }
  if ('peopleIds' in body && (!Array.isArray(body.peopleIds) || body.peopleIds.some((id) => typeof id !== 'string' || !UUID.test(id)))) throw new HttpError(400, 'Tick the people on this trip.')
  // The organisers' airport transfers run on one day each way (testers' feedback, 14 Dec 2026): pickup on the day the
  // hotel nights start, drop-off the morning after the last night. Anyone travelling on another day makes their own way.
  const direction = body.direction ? normalizeDirection(body.direction) : existing?.direction
  const day = 'localDate' in body ? date : existing?.local_date
  const transferDay = transferDays(event)[direction]
  if (!isAdmin(req) && transport === 'organisers' && day && transferDay && day !== transferDay) {
    throw new HttpError(400, direction === 'arrival'
      ? `The organisers’ airport pickup runs on ${longDate(transferDay)} only. Arriving on another day? Choose your own transportation to the hotel.`
      : `The organisers’ drop-off at the airport runs on ${longDate(transferDay)} only. Leaving on another day? Choose your own transportation to the airport.`)
  }
  // Travelling your own way, too, stays within the Olympiad (IOL Board, 21 Dec 2026). Organisers may record a date
  // a little outside it, for the rare case they have agreed by email.
  let allowed = ORGANISER_TRAVEL_WINDOW
  let early = false
  if (!isAdmin(req)) {
    const { kind } = (await query('SELECT kind FROM delegations WHERE id = $1', [existing?.delegation_id ?? req.params.delegationId])).rows[0]
    const { first, last, arrivalFirst } = travelWindow(kind)
    early = direction === 'arrival' && Boolean(arrivalFirst)
    allowed = { first: early ? arrivalFirst : first, last }
  }
  if (date && (date < allowed.first || date > allowed.last)) throw new HttpError(400, `Choose a date from ${longDate(allowed.first)} to ${longDate(allowed.last)}${early ? '' : ', the dates of the Olympiad'}: the day you reach or leave the hotel.`)
  return transport
}

app.post('/api/registration/delegations/:delegationId/travel', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  const transport = await checkTrip(req, req.body)
  const travel = await withTransaction(async (client) => {
    const row = (await client.query(
      `INSERT INTO travel_records (delegation_id, direction, travel_point, flight_service_number, local_date, local_time, terminal, change_status, transport)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [req.params.delegationId, normalizeDirection(req.body.direction), transport === 'own' ? null : optionalString(req.body.travelPoint), optionalString(req.body.flightServiceNumber),
        optionalString(req.body.localDate), optionalString(req.body.localTime), optionalString(req.body.terminal), normalizeChangeStatus(req.body.changeStatus), transport],
    )).rows[0]
    await setTripPeople(client, row.id, req.params.delegationId, req.body.peopleIds)
    await checkTripOrder(client, req.params.delegationId)
    await client.query(`UPDATE delegations SET travel_status = 'in_progress', updated_at = now() WHERE id = $1`, [req.params.delegationId])
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.params.delegationId, eventType: 'travel_saved', entityType: 'travel_record', entityId: row.id })
    return row
  })
  // Awaited, not left running: Cloud Run slows work that continues after the response is sent.
  await sendBadgesIfSettled(req.params.delegationId).catch((e) => console.error(e.message))
  res.status(201).json({ travelRecord: camelizeRow(travel) })
}))

app.patch('/api/registration/travel/:travelRecordId', ...signedIn, childAccess('travel', 'travelRecordId'), asyncHandler(async (req, res) => {
  const existing = (await query('SELECT * FROM travel_records WHERE id = $1', [req.params.travelRecordId])).rows[0]
  const transport = await checkTrip(req, req.body, existing)
  const travel = await withTransaction(async (client) => {
    const body = { ...req.body, transport }
    if (transport === 'own') body.travelPoint = null
    if (body.changeStatus) body.changeStatus = normalizeChangeStatus(body.changeStatus)
    const { sets, values } = buildUpdate(body, { travelPoint: 'travel_point', flightServiceNumber: 'flight_service_number', localDate: 'local_date', localTime: 'local_time', terminal: 'terminal', changeStatus: 'change_status', transport: 'transport' })
    values.push(req.params.travelRecordId)
    const result = await client.query(`UPDATE travel_records SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`, values)
    await setTripPeople(client, req.params.travelRecordId, req.delegationId, req.body.peopleIds)
    await checkTripOrder(client, req.delegationId)
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'travel_saved', entityType: 'travel_record', entityId: req.params.travelRecordId })
    return result.rows[0]
  })
  await sendBadgesIfSettled(req.delegationId).catch((e) => console.error(e.message))
  res.json({ travelRecord: camelizeRow(travel) })
}))

// A trip added by mistake, or a flight that was cancelled.
app.delete('/api/registration/travel/:travelRecordId', ...signedIn, childAccess('travel', 'travelRecordId'), asyncHandler(async (req, res) => {
  await requireTravelOpen(req)
  await query('DELETE FROM travel_records WHERE id = $1', [req.params.travelRecordId])
  await insertAudit(requireDb(), { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'travel_removed', entityType: 'travel_record', entityId: req.params.travelRecordId })
  res.status(204).end()
}))

// "I currently live in Thailand" (the user, 1 Jan 2027), asked of a jury member, their observer and a volunteer. The
// organisers' pickup is from the airport only, so someone who lives here comes on their own and nothing else is asked:
// ticking it takes them off any trip entered before.
app.put('/api/registration/members/:memberId/lives-in-thailand', ...signedIn, childAccess('members', 'memberId'), asyncHandler(async (req, res) => {
  const lives = req.body.livesInThailand
  if (typeof lives !== 'boolean') throw new HttpError(400, 'Say whether this person lives in Thailand.')
  const { kind } = (await query('SELECT kind FROM delegations WHERE id = $1', [req.delegationId])).rows[0]
  if (kind === 'country') throw new HttpError(400, 'Only jury members, their observers and volunteers are asked this.')
  await requireTravelOpen(req)
  const { member, removedTrips } = await withTransaction(async (client) => {
    const saved = (await client.query('UPDATE members SET lives_in_thailand = $1, updated_at = now() WHERE id = $2 RETURNING *', [lives, req.params.memberId])).rows[0]
    let removed = 0
    if (lives) {
      const trips = (await client.query('DELETE FROM travel_record_people WHERE member_id = $1 RETURNING travel_record_id', [req.params.memberId])).rows.map((t) => t.travel_record_id)
      // A trip nobody is left on goes too; one their observer is on stays.
      removed = (await client.query('DELETE FROM travel_records t WHERE t.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM travel_record_people p WHERE p.travel_record_id = t.id)', [trips])).rowCount
    }
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.delegationId, eventType: 'lives_in_thailand_saved', entityType: 'member', entityId: req.params.memberId, details: { livesInThailand: lives, removedTrips: removed } })
    return { member: saved, removedTrips: removed }
  })
  await sendBadgesIfSettled(req.delegationId).catch((e) => console.error(e.message))
  res.json({ member: camelizeRow(filterMember(member, req.user.role)), removedTrips })
}))

// The proof of payment is one or more files: each upload adds to it (the bank's confirmation for each transfer, say)
// and sends it to Finance again. A file can be removed until Finance confirms the payment, as long as one stays.
app.post('/api/registration/delegations/:delegationId/payment-proof', ...signedIn, delegationAccess('write'), upload.array('proof', MAX_PROOF_FILES), asyncHandler(async (req, res) => {
  const files = req.files ?? []
  if (!files.length) throw new HttpError(400, 'Choose the proof of transfer to upload.')
  checkFiles(files)
  // The day of the transfer, given with the proof's first files (meeting of 15 Dec 2026): it decides the fee tier.
  const transferredOn = optionalString(req.body.transferredOn)
  if (transferredOn) {
    const day = new Date(`${transferredOn}T12:00:00+07:00`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(transferredOn) || Number.isNaN(day.getTime())) throw new HttpError(400, 'Enter the date of the transfer.')
    if (day.getTime() > Date.now() + 36 * 60 * 60 * 1000) throw new HttpError(400, 'The date of the transfer cannot be in the future.')
  }
  const stored = []
  for (const file of files) {
    const extension = path.extname(file.originalname).toLowerCase() || '.bin'
    stored.push(await saveUpload(`${req.params.delegationId}/proof-${crypto.randomUUID()}${extension}`, file))
  }
  const response = await withTransaction(async (client) => {
    const open = (await openPaymentQuery(client, req.params.delegationId)).rows[0]
    if (!open) throw new HttpError(409, 'Save the invoice details before uploading the proof.')
    const fees = (await loadSettings(client)).fees
    // The fee goes by the day of the transfer when it is given (Finance checks it against the bank statement), and
    // otherwise by the day the proof is received.
    const payment = transferredOn ? await feeTierByTransfer(client, open, fees, transferredOn, req.user.id) : await catchUpFeeTier(client, open, fees)
    const already = (await client.query('SELECT count(*)::int AS n FROM attachments WHERE payment_id = $1', [payment.id])).rows[0].n
    if (already + files.length > MAX_PROOF_FILES) throw new HttpError(400, `The proof can have up to ${MAX_PROOF_FILES} files. Remove ${already ? 'one you no longer need' : 'some'} first, or put several in one PDF.`)
    const attachments = []
    for (const [i, file] of files.entries()) {
      attachments.push((await client.query(
        `INSERT INTO attachments (delegation_id, payment_id, kind, original_filename, stored_path, mime_type, size_bytes, uploaded_by_account_id)
         VALUES ($1, $2, 'payment_proof', $3, $4, $5, $6, $7)
         RETURNING id, delegation_id, payment_id, kind, original_filename, mime_type, size_bytes, created_at`,
        [req.params.delegationId, payment.id, file.originalname, stored[i], file.mimetype, file.size, req.user.id],
      )).rows[0])
    }
    const updated = (await client.query(
      `UPDATE payments SET proof_attachment_id = COALESCE(proof_attachment_id, $1), status = 'awaiting_review', review_note = NULL, updated_at = now() WHERE id = $2 RETURNING *`,
      [attachments[0].id, payment.id],
    )).rows[0]
    await client.query(`UPDATE delegations SET payment_status = 'awaiting_review', updated_at = now() WHERE id = $1`, [req.params.delegationId])
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: req.params.delegationId, eventType: 'payment_proof_uploaded', entityType: 'payment', entityId: payment.id, details: { originalFilenames: files.map((f) => f.originalname) } })
    return { payment: updated, attachments }
  })

  const d = (await query('SELECT country_territory, team_leader_email, national_representative_name, kind FROM delegations WHERE id = $1', [req.params.delegationId])).rows[0]
  const emailCtx = {
    kind: d.kind,
    countryTerritory: d.country_territory, fullName: d.national_representative_name, paymentReference: response.payment.payment_reference,
    amountDue: response.payment.amount_due, currency: response.payment.currency || 'USD', invoiceCount: response.payment.invoice_count,
    proofFilename: files.map((f) => f.originalname).join(', '), delegationId: req.params.delegationId, peopleUrl: `${portalUrl}/?step=people`,
  }
  sendEmail({ pool: requireDb(), to: d.team_leader_email, ...buildProofReceivedEmail(emailCtx), purpose: 'payment_proof_received', delegationId: req.params.delegationId, retry: true }).catch((e) => console.error(e.message))
  if (process.env.FINANCE_EMAIL) {
    sendEmail({ pool: requireDb(), to: process.env.FINANCE_EMAIL, ...buildFinanceAlertEmail(emailCtx), purpose: 'finance_proof_alert', delegationId: req.params.delegationId, retry: true }).catch((e) => console.error(e.message))
  }
  res.status(201).json({ payment: camelizeRow(response.payment), attachments: camelizeRows(response.attachments) })
}))

// A proof file uploaded by mistake, perhaps somebody's whole bank statement. It leaves storage too, like a signed form (1 Jan
// 2027): until then a copy stayed that nobody could see, while the page said it was removed. The activity log keeps its name.
app.delete('/api/registration/attachments/:attachmentId/proof', ...signedIn, asyncHandler(async (req, res) => {
  const attachment = (await query(`SELECT * FROM attachments WHERE id = $1 AND kind = 'payment_proof' AND payment_id IS NOT NULL`, [req.params.attachmentId])).rows[0]
  if (!attachment) throw new HttpError(404, 'File not found.')
  await authorizeDelegation(req, attachment.delegation_id, 'write')
  const payment = await withTransaction(async (client) => {
    const row = (await client.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [attachment.payment_id])).rows[0]
    if (!row || !['awaiting_review', 'rejected'].includes(row.status)) throw new HttpError(409, 'Finance has confirmed this payment, so its proof can no longer change.')
    const others = (await client.query('SELECT id FROM attachments WHERE payment_id = $1 AND id <> $2 ORDER BY created_at', [row.id, attachment.id])).rows
    if (!others.length) throw new HttpError(409, 'This is the only file of your proof. Upload the right one first, then remove this one.')
    const updated = (await client.query(
      `UPDATE payments SET proof_attachment_id = CASE WHEN proof_attachment_id = $1 THEN $2 ELSE proof_attachment_id END, updated_at = now() WHERE id = $3 RETURNING *`,
      [attachment.id, others[0].id, row.id],
    )).rows[0]
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: attachment.delegation_id, eventType: 'payment_proof_file_removed', entityType: 'attachment', entityId: attachment.id, details: { originalFilename: attachment.original_filename } })
    await client.query('DELETE FROM attachments WHERE id = $1', [attachment.id])
    return updated
  })
  await removeUpload(attachment.stored_path).catch((e) => console.error(`proof file not removed: ${e.message}`))
  res.json({ payment: camelizeRow(payment) })
}))

app.get('/api/registration/attachments/:attachmentId', ...signedIn, asyncHandler(async (req, res) => {
  const attachment = (await query('SELECT * FROM attachments WHERE id = $1', [req.params.attachmentId])).rows[0]
  if (!attachment) throw new HttpError(404, 'File not found.')
  if (req.user.role === 'finance_admin') {
    if (attachment.kind !== 'payment_proof') throw new HttpError(404, 'File not found.')
  } else {
    await authorizeDelegation(req, attachment.delegation_id, req.user.role === 'welfare_staff' ? 'none' : 'read')
  }
  // ?inline=1 lets staff preview a proof in the page. Only PDFs and images are ever stored, and nosniff
  // stops the browser from treating a file as anything other than its declared type.
  res.set('Content-Type', attachment.mime_type)
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${attachment.original_filename.replace(/[^\w.\- ]/g, '_')}"`)
  ;(await readUpload(attachment.stored_path)).on('error', (e) => { console.error(e.message); res.destroy() }).pipe(res)
}))

/**
 * Server-side check of what still blocks submission. `strict` also counts a volunteer who has not said how they travel
 * (that they live in Thailand, or their flights), for the organisers' list; the portal asks it before submitting.
 */
async function missingForSubmission(delegationId, { strict = false } = {}) {
  const d = (await query('SELECT * FROM delegations WHERE id = $1', [delegationId])).rows[0]
  const country = d.kind === 'country'
  const settings = await loadSettings(requireDb())
  const missing = []
  // Teams, People and Travel count as done once everything in them is filled in, which the checks below look at, so
  // pressing Continue on them is not needed (review of 27 Nov 2026). The first step and the review are still saved.
  const steps = country ? [['setup', 'Team and observers'], ['welfare', 'Review and requests']] : [['setup', 'Room'], ['welfare', 'Review and requests']]
  for (const [step, label] of steps) {
    if (!d.completed_steps.includes(step)) missing.push(`Finish “${label}”`)
  }
  // A jury member or volunteer pays only for an observer or a single room.
  if (country || delegationFees(settings.fees, d).total > 0) {
    const paid = await query(`SELECT 1 FROM payments WHERE delegation_id = $1 AND status IN ('awaiting_review', 'approved')`, [delegationId])
    if (!paid.rowCount) missing.push('Upload proof of payment')
  }
  const teams = (await query('SELECT id, name, contest_language FROM teams WHERE delegation_id = $1 ORDER BY code', [delegationId])).rows
  if (country) for (const team of teams.filter((t) => !t.contest_language)) missing.push(`${team.name}: team contest language missing`)
  const members = await query(
    `SELECT m.*, EXISTS (SELECT 1 FROM attachments a WHERE a.member_id = m.id AND a.kind = 'guardian_consent') AS has_consent,
       EXISTS (SELECT 1 FROM attachments a WHERE a.member_id = m.id AND a.kind = 'photo') AS has_photo
     FROM members m WHERE m.delegation_id = $1 ORDER BY m.created_at`,
    [delegationId],
  )
  for (const member of members.rows) {
    const gaps = missingMemberDetails(member)
    if (needsGuardianConsent(member, settings.guardianConsent) && !member.has_consent) gaps.push('guardian consent form')
    if (['jury', 'volunteer'].includes(member.role) && !member.has_photo) gaps.push('photo')
    if (gaps.length) missing.push(`${member.display_name}: ${gaps.join(', ')}`)
  }
  // People must match what the fees were worked out from (Team and observers): four contestants and a Team Leader
  // for each team, and the observers chosen (IOL Board, 16 Nov 2026).
  if (country) {
    for (const team of teams) {
      if (!members.rows.some((m) => m.role === 'team_leader' && m.team_id === team.id)) missing.push(`${team.name}: add its Team Leader in People`)
      const n = members.rows.filter((m) => m.role === 'contestant' && m.team_id === team.id).length
      if (n !== 4) missing.push(`${team.name}: ${n} of 4 contestants in People`)
    }
  } else if (!members.rows.some((m) => m.role === d.kind)) missing.push('Your details: not filled in yet')
  const observers = members.rows.filter((m) => m.role === 'observer').length
  if (observers !== d.number_of_observers) missing.push(country ? `Observers: ${d.number_of_observers} in Team and observers, ${observers} in People` : `Your details: ${observers < d.number_of_observers ? 'the observer’s details are not filled in yet' : 'an observer more than was chosen'}`)
  // Everyone is on an arrival and a departure, those who make their own way too (meeting of 24 Nov 2026).
  if (members.rows.length) for (const gap of await missingTravel(delegationId, { strict })) missing.push(`Travel: ${gap}`)
  // Consent forms (meeting of 24 Nov 2026): the signed forms uploaded, and a tick for each person.
  const unanswered = members.rows.filter((m) => m.photo_consent === null || m.photo_consent === undefined)
  if (unanswered.length) missing.push(`Consent forms: tick whether ${unanswered.map((m) => m.display_name).join(', ')} ${unanswered.length === 1 ? 'consents' : 'consent'}`)
  const consentFiles = (await query(`SELECT 1 FROM attachments WHERE delegation_id = $1 AND kind = 'consent_form' LIMIT 1`, [delegationId])).rowCount
  if (!consentFiles) missing.push('Consent forms: upload the signed forms')
  const payment = (await query('SELECT * FROM payments WHERE delegation_id = $1 ORDER BY created_at DESC LIMIT 1', [delegationId])).rows[0]
  if (await splitsOutOfStep(d, payment)) missing.push('Invoice amounts: update them in Payment, the total has changed')
  return { delegation: d, missing }
}

// Registrations not submitted yet and what each still needs, for the registration team to follow up (IOL Board, 16 Nov 2026).
app.get('/api/admin/incomplete', ...signedIn, requireRole('registration_admin', 'viewer'), asyncHandler(async (_req, res) => {
  const drafts = (await query(`SELECT id FROM delegations WHERE registration_status = 'draft' ORDER BY kind, country_territory`)).rows
  const rows = []
  for (const { id } of drafts) {
    const { delegation: d, missing } = await missingForSubmission(id, { strict: true })
    const lastEmail = (await query(`SELECT purpose, created_at FROM email_deliveries WHERE delegation_id = $1 AND purpose LIKE 'reminder_%' ORDER BY created_at DESC LIMIT 1`, [id])).rows[0]
    rows.push({
      id, countryTerritory: d.country_territory, kind: d.kind, name: d.national_representative_name, email: d.team_leader_email, paymentStatus: d.payment_status,
      updatedAt: d.updated_at, createdAt: d.created_at, missing, lastReminder: lastEmail ? { purpose: lastEmail.purpose, sentAt: lastEmail.created_at } : null,
    })
  }
  res.json({ registrations: rows })
}))

app.post('/api/registration/delegations/:delegationId/submit', ...signedIn, delegationAccess('write'), asyncHandler(async (req, res) => {
  const { delegation: current, missing } = await missingForSubmission(req.params.delegationId)
  if (current.registration_status !== 'draft') throw new HttpError(409, 'This registration has already been submitted.')
  if (missing.length) return res.status(409).json({ error: 'Finish the remaining steps first.', missing })
  // Both notices on Submit must be ticked: the royal reception's dress code and protocol, and travel insurance.
  if (req.body?.acknowledgeDressCode !== true || req.body?.acknowledgeInsurance !== true) {
    throw new HttpError(400, 'Tick both boxes above the Submit button: the dress code and protocol, and travel insurance.')
  }
  const submitted = await withTransaction(async (client) => {
    const row = (await client.query(
      `UPDATE delegations SET registration_status = 'submitted', submitted_at = now(), dress_code_acknowledged_at = now(), insurance_acknowledged_at = now(), updated_at = now()
       WHERE id = $1 AND registration_status = 'draft' RETURNING *`,
      [req.params.delegationId],
    )).rows[0]
    if (!row) throw new HttpError(409, 'This registration has already been submitted.')
    await insertAudit(client, { actorAccountId: req.user.id, delegationId: row.id, eventType: 'registration_submitted', entityType: 'delegation', entityId: row.id })
    return row
  })
  // The emails are awaited (Cloud Run slows work left running after the response); a failure is logged, not shown.
  await notifySubmitted(submitted).catch((e) => console.error(e.message))
  res.json({ delegation: camelizeRow(submitted) })
}))

/** The "registration submitted" email with the invoice PDF attached, then the badges if everything is already in. */
async function notifySubmitted(d) {
  const [payment, travelGaps] = await Promise.all([
    query('SELECT * FROM payments WHERE delegation_id = $1 ORDER BY created_at DESC LIMIT 1', [d.id]).then((r) => r.rows[0] ?? null),
    missingTravel(d.id),
  ])
  // A split invoice is attached as one PDF per payer, as each payer pays their own. A jury member or volunteer with
  // nothing to pay gets no invoice.
  const settings = await loadSettings(requireDb())
  const owes = d.kind === 'country' || delegationFees(settings.fees, d).total > 0 || ['awaiting_review', 'approved'].includes(payment?.status)
  const parts = !owes ? [] : payment?.invoice_splits?.length ? payment.invoice_splits.map((_, i) => i + 1) : [null]
  const attachments = await Promise.all(parts.map(async (part) => ({ filename: invoiceFilename(d, payment, part), content: await delegationInvoice(d, payment, part), contentType: 'application/pdf' })))
  const { subject, html } = buildRegistrationSubmittedEmail({
    countryTerritory: d.country_territory, fullName: d.national_representative_name, numberOfTeams: d.number_of_teams, numberOfObservers: d.number_of_observers,
    paymentConfirmed: payment?.status === 'approved', travelComplete: !travelGaps.length, travelUrl: `${portalUrl}/?step=travel`,
    kind: d.kind, owes, peopleDeadline: settings.event.peopleDeadline, travelDeadline: settings.event.travelDeadline,
    peopleClosed: pastDay(settings.event.peopleDeadline), travelClosed: pastDay(settings.event.travelDeadline),
  })
  // Kept and tried again if sending fails, so the badges below do not wait on it.
  await sendEmail({ pool: requireDb(), to: d.team_leader_email, subject, html, attachments, purpose: 'registration_submitted', delegationId: d.id, retry: true })
  await sendBadgesIfSettled(d.id)
}

/**
 * The delegation's invoice PDF, priced at the fee tier the invoice was issued at, so its total and due date hold.
 * `part` (from 1) is one payer's invoice of a split; without it, every invoice.
 */
async function delegationInvoice(d, payment, part = null) {
  const settings = await loadSettings(requireDb())
  return invoicePdf({ delegation: d, payment, fees: delegationFees(settings.fees, d, payment?.fee_tier), invoice: settings.invoice, part })
}

/**
 * The fee depends on the day the proof of payment is received. An invoice still waiting for its proof after the last
 * early-bird day moves to the regular fee (a split one then asks for its amounts again, see splitsOutOfStep). A proof
 * already received keeps its tier, also when Finance returns it for a missing file.
 */
async function catchUpFeeTier(db, payment, fees) {
  if (payment?.status !== 'awaiting_proof' || payment.fee_tier !== 'early_bird' || !pastEarlyBirdGrace(fees)) return payment
  const d = (await db.query('SELECT * FROM delegations WHERE id = $1', [payment.delegation_id])).rows[0]
  const updated = (await db.query(
    `UPDATE payments SET fee_tier = 'normal', amount_due = $1, updated_at = now() WHERE id = $2 AND status = 'awaiting_proof' AND fee_tier = 'early_bird' RETURNING *`,
    [delegationFees(fees, d, 'normal').total, payment.id],
  )).rows[0]
  if (updated) await insertAudit(db, { actorAccountId: null, delegationId: d.id, eventType: 'fee_tier_changed', entityType: 'payment', entityId: payment.id, details: { feeTier: 'normal', reason: 'proof not received by the last early-bird day' } })
  return updated ?? payment
}

/**
 * Sets the fee tier by the day of the transfer (meeting of 15 Dec 2026): by the last early-bird day, the early bird
 * fee, also when the proof comes later; after it, the regular fee. The day is kept for Finance to check.
 */
async function feeTierByTransfer(db, payment, fees, transferredOn, actorAccountId) {
  const d = (await db.query('SELECT * FROM delegations WHERE id = $1', [payment.delegation_id])).rows[0]
  // Only a country's fees have an early bird rate; a jury member's or volunteer's day is kept all the same.
  const tier = (d.kind ?? 'country') === 'country' ? feeTier(fees, new Date(`${transferredOn}T12:00:00+07:00`)) : payment.fee_tier
  const updated = (await db.query(
    'UPDATE payments SET transferred_on = $1, fee_tier = $2, amount_due = $3, updated_at = now() WHERE id = $4 RETURNING *',
    [transferredOn, tier, tier === payment.fee_tier ? payment.amount_due : delegationFees(fees, d, tier).total, payment.id],
  )).rows[0]
  if (tier !== payment.fee_tier) await insertAudit(db, { actorAccountId, delegationId: d.id, eventType: 'fee_tier_changed', entityType: 'payment', entityId: payment.id, details: { feeTier: tier, reason: `transferred on ${transferredOn}` } })
  return updated
}

/** True when an unpaid invoice was split for a total that has since changed (more observers, a single room). */
async function splitsOutOfStep(d, payment) {
  if (!payment?.invoice_splits || !['awaiting_proof', 'rejected'].includes(payment.status)) return false
  const { fees } = await loadSettings(requireDb())
  const total = delegationFees(fees, d, payment.fee_tier).total
  return payment.invoice_splits.reduce((sum, item) => sum + cents(item.amount), 0) !== cents(total)
}

function invoiceFilename(d, payment, part = null) {
  const number = payment?.invoice_number?.split('/')[1]
  return `IOL2027-invoice-${number ? `${number}-${part ? `${part}-` : ''}` : ''}${d.country_territory.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '')}.pdf`
}

/* ------------------------------------------------------------------ */
/* Participant                                                         */
/* ------------------------------------------------------------------ */

app.get('/api/participant/me', ...signedIn, requireRole('participant'), asyncHandler(async (req, res) => {
  if (!req.user.memberId) throw new HttpError(404, 'This account is not linked to a participant record yet.')
  const member = (await query(
    `SELECT m.*, d.country_territory, t.name AS team_name, bc.status AS badge_status
     FROM members m JOIN delegations d ON d.id = m.delegation_id
     LEFT JOIN teams t ON t.id = m.team_id LEFT JOIN badge_credentials bc ON bc.member_id = m.id
     WHERE m.id = $1`,
    [req.user.memberId],
  )).rows[0]
  if (!member) throw new HttpError(404, 'Participant record not found.')
  res.json({ member: camelizeRow(member) })
}))

/* ------------------------------------------------------------------ */
/* Badges and check-in                                                 */
/* ------------------------------------------------------------------ */

app.post('/api/registration/members/:memberId/badge', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
  const member = (await query('SELECT id, delegation_id, display_name, badge_name, role FROM members WHERE id = $1', [req.params.memberId])).rows[0]
  if (!member) throw new HttpError(404, 'Member not found.')
  const { credential, payload } = await issueBadge(requireDb(), { memberId: member.id })
  const qrDataUrl = await badgeQrDataUrl(payload)
  await insertAudit(requireDb(), { actorAccountId: req.user.id, delegationId: member.delegation_id, eventType: 'badge_issued', entityType: 'member', entityId: member.id, details: { publicId: credential.public_id } })
  res.status(201).json({ badge: camelizeRow(credential), member: camelizeRow(member), qrDataUrl })
}))

/** Whose badge it is, as the scanner shows it: name, role, and country (or assignment, for staff). */
const badgeHolder = (c) => ({
  kind: c.staff_id ? 'staff' : 'member', displayName: c.display_name, badgeName: c.badge_name, officialName: c.official_name,
  role: c.role, place: c.place, team: c.team_name,
})

app.post('/api/registration/check-in/scan', ...signedIn, requireRole('checkin_staff', 'registration_admin'), asyncHandler(async (req, res) => {
  const checkpoint = requiredString(req.body.checkpoint, 'Checkpoint')
  if (checkpoint.length > 80) throw new HttpError(400, 'Checkpoint must be at most 80 characters.')
  const credential = await findBadge(requiredString(req.body.payload, 'Badge code'))
  const result = credential.status === 'active' ? 'accepted' : 'revoked'
  const scan = (await query(
    `INSERT INTO check_in_events (badge_credential_id, member_id, staff_id, scanned_by_account_id, checkpoint, result) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [credential.id, credential.member_id, credential.staff_id, req.user.id, checkpoint, result],
  )).rows[0]
  res.status(result === 'accepted' ? 201 : 409).json({ accepted: result === 'accepted', holder: badgeHolder(credential), scan: camelizeRow(scan) })
}))

/* ------------------------------------------------------------------ */
/* Staff back office (admin.js)                                        */
/* ------------------------------------------------------------------ */

registerAdminRoutes(app, { signedIn })
registerBadgeRoutes(app, { signedIn })
registerContentRoutes(app, { signedIn })
registerPeopleRoutes(app, { signedIn })
registerVolunteerRoutes(app, { signedIn })

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')))

app.use((error, req, res, _next) => {
  // multer: a file over the size limit, or more files in one upload than the route takes.
  const tooMany = error.code === 'LIMIT_UNEXPECTED_FILE' || error.code === 'LIMIT_FILE_COUNT'
  // PostgreSQL: a value it cannot read as a number, date or id, or one too long for its column (recheck of 1 Dec 2026).
  const badValue = ['22P02', '22007', '22008', '22001', '22003'].includes(error.code)
  const status = error.status || (error.code === 'LIMIT_FILE_SIZE' || tooMany || badValue ? 400 : 500)
  if (status >= 500 || badValue) console.error(error)
  const message = error.code === 'LIMIT_FILE_SIZE' ? (error.field === 'photo' && !req.path.startsWith('/api/content') ? 'The photo is larger than 5 MB.' : 'The file is larger than 10 MB.')
    : badValue ? 'One of the values is not in a form the system can read. Check what you entered and try again.'
    : tooMany ? 'Too many files in one upload. Upload them a few at a time.'
    : status >= 500 ? 'Something went wrong on our side. Please try again.' : error.message
  res.status(status).json({ error: message })
})

app.listen(port, () => {
  console.log(`IOL 2027 registration API listening on port ${port}`)
})
