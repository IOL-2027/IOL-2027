// Staff back office: dashboards, payment review, invitation codes, people status, exports, activity log,
// organiser settings and staff accounts. Who may call what is listed in docs/ROLES.md.
import crypto from 'node:crypto'
import { HttpError, ROLES, filterMember, hashPassword, requireRole } from './auth.js'
import { buildInviteEmail, buildPaymentConfirmedEmail, buildPickupEmail, buildProofReturnedEmail, retryEmail, sendEmail } from './email.js'
import { backProblem } from './badge-pdf.js'
import { formatPhone } from './phone.js'
import { missingTravel, sendBadgesIfSettled } from './badges.js'
import {
  calculateFees, cleanBadgeBack, cleanBadgeSettings, cleanEvent, cleanFees, cleanGuardianConsent, cleanInvoice, defaultFeeCategory, delegationFees, feeCategories,
  ageOn, dueDateFor, loadSettings, needsGuardianConsent, singleRoomCount,
} from './fees.js'

// The example on the Fees settings and the sample invoice: an accredited country with two teams, one observer and one single room.
const exampleFees = (fees) => calculateFees(fees, { numberOfTeams: 2, numberOfObservers: 1, category: 'accredited', singleRooms: 1 })
import { invoicePdf } from './invoice-pdf.js'
import { codesPdf } from './codes-pdf.js'
import { photoDownloads, websiteEntries } from './people-pages.js'
import { issuePasswordCode } from './codes.js'
import {
  asyncHandler, camelizeRow, camelizeRows, hasNoMailbox, insertAudit, isEmail, missingMemberDetails, optionalString, query,
  requireDb, requiredString, portalUrl, withTransaction, PLAN_OUTDATED, TRIP_NOW,
} from './lib.js'

/** Roles an organiser can give out directly. Team Leaders come from invitation codes, participants from their Team Leader. */
const STAFF_ROLES = ROLES.filter((role) => !['team_leader', 'participant'].includes(role))

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

/** "2027-07-21 14:05:09": Bangkok time, which spreadsheets read as a date and time. */
const bangkokTime = (date) => new Date(date.getTime() + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ')

function csvCell(value) {
  let text = value === null || value === undefined ? '' : value instanceof Date ? bangkokTime(value) : typeof value === 'boolean' ? (value ? 'yes' : 'no')
    : Array.isArray(value) ? value.join('; ') : String(value)
  // A cell starting with = + - @ would run as a formula when opened in a spreadsheet.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function sendCsv(res, name, columns, rows) {
  const lines = [columns.map(([, header]) => csvCell(header)).join(','), ...rows.map((row) => columns.map(([key]) => csvCell(key === 'mobile_whatsapp' ? formatPhone(row[key]) : row[key])).join(','))]
  res.set('Content-Type', 'text/csv; charset=utf-8')
  res.set('Content-Disposition', `attachment; filename="iol2027-${name}-${new Date().toISOString().slice(0, 10)}.csv"`)
  // The byte-order mark makes Excel read the file as UTF-8, so Thai and accented names survive.
  res.send(`﻿${lines.join('\r\n')}\r\n`)
}

/* ------------------------------------------------------------------ */
/* People status                                                       */
/* ------------------------------------------------------------------ */

const STAGES = ['registered', 'payment_review', 'paid', 'badge_issued', 'checked_in']

// Payment for the lists and totals. A jury member or volunteer without an observer or a single room owes nothing and never
// gets an invoice: they show as "Nothing to pay", not as a proof still to come. `d` is the delegation.
const PAYMENT_STATUS = `CASE WHEN d.kind <> 'country' AND d.payment_status = 'awaiting_proof' AND coalesce(d.number_of_observers, 0) = 0
  AND NOT coalesce(d.single_rooms->'teamLeaders' @> 'true'::jsonb, false) THEN 'nothing_to_pay' ELSE d.payment_status END`

// Travel for the lists and totals, by the rule the badges wait for (missingTravel in badges.js): complete once everyone
// has a dated arrival and departure, or lives in Thailand (the user, 1 Jan 2027). A volunteer who submitted without any
// trip before that was asked needs none either.
const datedTrip = (direction) => `EXISTS (SELECT 1 FROM travel_record_people tp JOIN travel_records tr ON tr.id = tp.travel_record_id
  WHERE tp.member_id = m.id AND tr.direction = '${direction}' AND tr.local_date IS NOT NULL)`
// A country by its name; a jury member or volunteer by their own, as they all share their code's label ("IOL 2027 jury").
const REGISTRATION_NAME = `CASE WHEN d.kind = 'country' THEN d.country_territory ELSE initcap(d.kind) || ' · ' || coalesce(nullif(trim(d.national_representative_name), ''), d.team_leader_email) END`
const TRAVEL_STATUS = `CASE
  WHEN EXISTS (SELECT 1 FROM members m WHERE m.delegation_id = d.id)
    AND NOT EXISTS (SELECT 1 FROM members m WHERE m.delegation_id = d.id AND NOT m.lives_in_thailand) THEN 'not_needed'
  WHEN NOT EXISTS (SELECT 1 FROM travel_records tr WHERE tr.delegation_id = d.id)
    AND NOT EXISTS (SELECT 1 FROM members m WHERE m.delegation_id = d.id AND m.lives_in_thailand)
    THEN CASE WHEN d.kind = 'volunteer' AND d.registration_status NOT IN ('draft', 'cancelled') THEN 'not_needed' ELSE 'fill_later' END
  WHEN EXISTS (SELECT 1 FROM members m WHERE m.delegation_id = d.id)
    AND NOT EXISTS (SELECT 1 FROM members m WHERE m.delegation_id = d.id AND NOT m.lives_in_thailand AND NOT (${datedTrip('arrival')} AND ${datedTrip('departure')})) THEN 'complete'
  ELSE 'in_progress' END`

function stageOf(row) {
  if (row.checked_in_at) return 'checked_in'
  if (row.badge_status === 'active') return 'badge_issued'
  if (row.payment_status === 'approved') return 'paid'
  if (row.payment_status === 'awaiting_review') return 'payment_review'
  return 'registered'
}

async function peopleRows() {
  const [settings, result] = await Promise.all([
    loadSettings(requireDb()),
    query(
      `SELECT m.*, d.country_territory, d.kind, d.payment_status, d.registration_status, t.name AS team_name, bc.status AS badge_status,
         (SELECT max(ce.scanned_at) FROM check_in_events ce WHERE ce.member_id = m.id AND ce.result = 'accepted') AS checked_in_at,
         EXISTS (SELECT 1 FROM attachments a WHERE a.member_id = m.id AND a.kind = 'guardian_consent') AS has_guardian_consent
       FROM members m JOIN delegations d ON d.id = m.delegation_id
       LEFT JOIN teams t ON t.id = m.team_id LEFT JOIN badge_credentials bc ON bc.member_id = m.id
       ORDER BY d.country_territory, CASE m.role WHEN 'team_leader' THEN 0 WHEN 'contestant' THEN 1 ELSE 2 END, m.display_name`,
    ),
  ])
  return result.rows.map((row) => ({
    ...row,
    stage: stageOf(row),
    missing_details: missingMemberDetails(row),
    needs_guardian_consent: needsGuardianConsent(row, settings.guardianConsent),
  }))
}

/**
 * What the Jury coordinator works from (IOL Board, 21 Dec 2026): every country that has signed up, with its teams, the
 * contest languages chosen, and each contestant's individual contest language and contest accessibility requirements.
 * Each team comes with its Team Leader and their phone, so the coordinator can reach it during the contests (the user,
 * 22 Dec 2026). Nothing else about the people: no passports, health, food, or contestants' contacts.
 */
async function contestOverview() {
  const [delegations, teams, contestants, leaders] = await Promise.all([
    query(`SELECT id, country_territory, registration_status, payment_status, submitted_at, number_of_teams FROM delegations WHERE kind = 'country' AND registration_status <> 'cancelled' ORDER BY country_territory`),
    query(`SELECT t.id, t.delegation_id, t.name, t.code, t.contest_language FROM teams t JOIN delegations d ON d.id = t.delegation_id WHERE d.kind = 'country' ORDER BY t.code`),
    query(`SELECT m.id, m.delegation_id, m.team_id, m.display_name, m.exam_language, m.contest_access_needs, m.contest_access_notes
           FROM members m JOIN delegations d ON d.id = m.delegation_id WHERE d.kind = 'country' AND m.role = 'contestant' ORDER BY m.display_name`),
    query(`SELECT m.team_id, m.display_name, m.mobile_whatsapp FROM members m JOIN delegations d ON d.id = m.delegation_id WHERE d.kind = 'country' AND m.role = 'team_leader'`),
  ])
  const leaderOf = (teamId) => { const m = leaders.rows.find((x) => x.team_id === teamId); return m ? { name: m.display_name, phone: formatPhone(m.mobile_whatsapp) } : null }
  const person = (m) => ({ id: m.id, displayName: m.display_name, examLanguage: m.exam_language, accessNeeds: m.contest_access_needs, accessNotes: m.contest_access_notes })
  return delegations.rows.map((d) => ({
    id: d.id, countryTerritory: d.country_territory, registrationStatus: d.registration_status, paymentStatus: d.payment_status, submittedAt: d.submitted_at,
    teams: teams.rows.filter((t) => t.delegation_id === d.id).map((t) => ({
      id: t.id, name: t.name, code: t.code, contestLanguage: t.contest_language, teamLeader: leaderOf(t.id),
      contestants: contestants.rows.filter((m) => m.team_id === t.id).map(person),
    })),
    unassigned: contestants.rows.filter((m) => m.delegation_id === d.id && !m.team_id).map(person),
  }))
}

/** The contest overview as CSV rows, one per team. */
async function contestRows() {
  return (await contestOverview()).flatMap((d) => d.teams.map((t) => ({
    country_territory: d.countryTerritory, registration_status: d.registrationStatus, payment_status: d.paymentStatus, team_name: t.name,
    team_leader: t.teamLeader?.name ?? '', team_leader_phone: t.teamLeader?.phone ?? '', team_contest_language: t.contestLanguage ?? '', contestants: t.contestants.length,
    individual_languages: [...new Set(t.contestants.map((m) => m.examLanguage).filter(Boolean))].join('; '),
    with_access_needs: t.contestants.filter((m) => m.accessNeeds === true).length,
  })))
}

/** The website page each kind of registration appears on. */
const PEOPLE_PAGE = { jury: 'jury', volunteer: 'volunteers' }

/**
 * The jury (meeting of 22 Dec 2026), and since 1 Jan 2027 the volunteers in the same way: each one who has signed up and,
 * for the jury, the observer they bring, with how to reach them (the user, 22 Dec 2026: email, WhatsApp phone, arrival and
 * departure, or that they live in Thailand), whether their photo is in, their consent answer, and whether they are on the
 * website. No passports, dates of birth, food or health notes, or payments.
 */
async function signedUp(kind) {
  const [delegations, people, trips, onWebsite] = await Promise.all([
    query(`SELECT id, national_representative_name, team_leader_email, registration_status, submitted_at, number_of_observers FROM delegations WHERE kind = $1 AND registration_status <> 'cancelled' ORDER BY national_representative_name NULLS LAST, created_at`, [kind]),
    query(`SELECT m.id, m.delegation_id, m.role, m.display_name, m.official_name, m.mobile_whatsapp, m.photo_consent, m.lives_in_thailand, EXISTS (SELECT 1 FROM attachments a WHERE a.member_id = m.id AND a.kind = 'photo') AS has_photo
           FROM members m JOIN delegations d ON d.id = m.delegation_id WHERE d.kind = $1 AND m.role IN ($1, 'observer') ORDER BY m.created_at`, [kind]),
    query(`SELECT trp.member_id, tr.direction, tr.local_date, tr.local_time, tr.flight_service_number, tr.travel_point, tr.transport
           FROM travel_records tr JOIN travel_record_people trp ON trp.travel_record_id = tr.id JOIN delegations d ON d.id = tr.delegation_id WHERE d.kind = $1`, [kind]),
    websiteEntries(PEOPLE_PAGE[kind]),
  ])
  const trip = (id, direction) => {
    const t = trips.rows.find((x) => x.member_id === id && x.direction === direction)
    return t ? { date: t.local_date, time: t.local_time ? String(t.local_time).slice(0, 5) : null, flight: t.flight_service_number, airport: t.travel_point, transport: t.transport } : null
  }
  return delegations.rows.map((d) => {
    const mine = people.rows.filter((m) => m.delegation_id === d.id)
    const self = mine.find((m) => m.role === kind)
    const person = (m, name, email) => ({
      name, officialName: m?.official_name || null, email, phone: formatPhone(m?.mobile_whatsapp), livesInThailand: Boolean(m?.lives_in_thailand),
      arrival: m ? trip(m.id, 'arrival') : null, departure: m ? trip(m.id, 'departure') : null,
    })
    return {
      id: d.id, ...person(self, self?.display_name || d.national_representative_name || null, d.team_leader_email),
      registrationStatus: d.registration_status, submittedAt: d.submitted_at, observersChosen: d.number_of_observers ?? 0,
      // For the website's Jury and Volunteers pages: consent is true, false, or null until they answer.
      memberId: self?.id ?? null, hasPhoto: Boolean(self?.has_photo), consent: self?.photo_consent ?? null, website: onWebsite.get(self?.id) ?? null,
      observers: mine.filter((m) => m.role === 'observer').map((m) => ({ id: m.id, ...person(m, m.display_name, null) })),
    }
  })
}

/* ------------------------------------------------------------------ */
/* Invitation codes                                                    */
/* ------------------------------------------------------------------ */

// A code is random from end to end and says nothing about its country, so nobody can work out one country's code from
// another's (31 Dec 2026; it used to start with the country's letters). Without vowels, so that no code spells a word,
// and without 0/O and 1/I, which are easy to misread: 4.9 billion possible codes.
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
const CODE_CHARS = `${CODE_LETTERS}23456789`
const randomFrom = (chars, length) => Array.from({ length }, () => chars[crypto.randomInt(chars.length)]).join('')
const newInviteCode = () => `IOL2027-${randomFrom(CODE_LETTERS, 3)}-${randomFrom(CODE_CHARS, 4)}`

// Test codes stay in use beside the real ones until registration opens. Their country's name ends in "(TEST)", which
// makes it a different name; lists and counts of codes to send out leave them aside.
const REAL_CODE = `country_territory NOT ILIKE '%(TEST)%'`

async function sendInvite(invite, actorId) {
  if (invite.status !== 'active') throw new HttpError(409, 'Only active, unused codes can be sent.')
  if (!invite.contact_email) throw new HttpError(400, 'Add a contact email before sending.')
  // The email is written to a country's contact. The jury's and the volunteers' codes go out with the organisers' own email.
  if (invite.kind !== 'country') throw new HttpError(400, 'Only a country’s code is sent from here. Send the jury’s or the volunteers’ code with your own email.')
  const { subject, html } = buildInviteEmail({ countryTerritory: invite.country_territory, organisation: invite.accredited_organisation, code: invite.code, portalUrl })
  let emailSent = false
  try {
    emailSent = (await sendEmail({ pool: requireDb(), to: invite.contact_email, subject, html, purpose: 'invite_code' })).configured
  } catch (error) {
    console.error('invite email failed', error.message)
    throw new HttpError(502, 'The invitation email could not be sent. Check the email log and try again.')
  }
  const row = (await query(
    `UPDATE invite_codes SET sent_at = now(), send_count = send_count + 1, updated_at = now() WHERE id = $1 RETURNING *`,
    [invite.id],
  )).rows[0]
  await insertAudit(requireDb(), { actorAccountId: actorId, eventType: 'invite_sent', entityType: 'invite_code', entityId: invite.id, details: { emailSent } })
  return { invite: row, emailSent }
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

export function registerAdminRoutes(app, { signedIn }) {
  /* Overview ------------------------------------------------------- */

  app.get('/api/admin/dashboard', ...signedIn, requireRole('registration_admin', 'finance_admin', 'viewer'), asyncHandler(async (_req, res) => {
    const [countries, registration, payment, travel, people, proofQueue, invites, unsent, emails, all] = await Promise.all([
      // Countries on their own: the counts by status below take in the jury members and volunteers too.
      query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE registration_status = 'submitted')::int AS submitted FROM delegations WHERE kind = 'country'`),
      query('SELECT registration_status AS status, count(*)::int AS count FROM delegations GROUP BY 1 ORDER BY 1'),
      query(`SELECT ${PAYMENT_STATUS} AS status, count(*)::int AS count FROM delegations d GROUP BY 1 ORDER BY 1`),
      query(`SELECT ${TRAVEL_STATUS} AS status, count(*)::int AS count FROM delegations d GROUP BY 1 ORDER BY 1`),
      query('SELECT role AS status, count(*)::int AS count FROM members GROUP BY 1 ORDER BY 1'),
      query(`SELECT count(*)::int AS count FROM payments WHERE status = 'awaiting_review'`),
      query(`SELECT status, count(*)::int AS count FROM invite_codes WHERE NOT shared AND (status <> 'active' OR ${REAL_CODE}) GROUP BY 1 ORDER BY 1`),
      query(`SELECT count(*)::int AS count FROM invite_codes WHERE status = 'active' AND NOT shared AND sent_at IS NULL AND ${REAL_CODE}`),
      // Emails kept for retrying that gave up; the email log can try them again.
      query(`SELECT count(*)::int AS count FROM email_deliveries WHERE status = 'failed' AND message IS NOT NULL`),
      peopleRows(),
    ])
    const stages = STAGES.map((stage) => ({ status: stage, count: all.filter((p) => p.stage === stage).length }))
    res.json({
      countries: countries.rows[0], registration: registration.rows, payment: payment.rows, travel: travel.rows, people: people.rows, invites: invites.rows,
      stages, proofsWaiting: proofQueue.rows[0].count, invitesNotSent: unsent.rows[0].count, emailsFailed: emails.rows[0].count,
    })
  }))

  // The Jury coordinator's page: countries, contest languages and contest accessibility requirements.
  app.get('/api/admin/contest', ...signedIn, requireRole('jury_coordinator', 'registration_admin'), asyncHandler(async (_req, res) => {
    res.json({ countries: await contestOverview() })
  }))

  // The jury and their observers, in a tab of their own beside the Contest page.
  app.get('/api/admin/jury', ...signedIn, requireRole('jury_coordinator', 'registration_admin'), asyncHandler(async (_req, res) => {
    const [jury, photos] = await Promise.all([signedUp('jury'), photoDownloads('jury')])
    res.json({ jury, photos })
  }))

  // The volunteers who have signed up with their code, as opposed to those who applied on the website (volunteers.js).
  app.get('/api/admin/volunteers', ...signedIn, requireRole('registration_admin'), asyncHandler(async (_req, res) => {
    const [volunteers, photos] = await Promise.all([signedUp('volunteer'), photoDownloads('volunteers')])
    res.json({ volunteers, photos })
  }))

  app.get('/api/admin/delegations', ...signedIn, requireRole('registration_admin', 'finance_admin', 'welfare_staff'), asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT d.id, d.kind, d.country_territory, d.national_representative_name, d.team_leader_email, d.number_of_teams, d.number_of_observers,
         d.fee_category, d.registration_status, ${PAYMENT_STATUS} AS payment_status, ${TRAVEL_STATUS} AS travel_status, d.submitted_at,
         (SELECT count(*)::int FROM members m WHERE m.delegation_id = d.id) AS people
       FROM delegations d ORDER BY d.country_territory, d.national_representative_name, d.created_at`,
    )
    res.json({ delegations: camelizeRows(result.rows) })
  }))

  /* Payments ------------------------------------------------------- */

  app.get('/api/admin/payments', ...signedIn, requireRole('finance_admin', 'registration_admin'), asyncHandler(async (req, res) => {
    const status = optionalString(req.query.status)
    const result = await query(
      `SELECT p.*, d.kind, d.country_territory, d.national_representative_name, d.team_leader_email, d.number_of_teams, d.number_of_observers, d.fee_category, d.single_rooms,
         a.original_filename AS proof_filename, a.mime_type AS proof_mime_type, r.full_name AS reviewed_by_name,
         -- Every file of the proof, oldest first (a proof can be several files).
         COALESCE((SELECT json_agg(json_build_object('id', f.id, 'filename', f.original_filename, 'mimeType', f.mime_type, 'createdAt', f.created_at) ORDER BY f.created_at)
           FROM attachments f WHERE f.payment_id = p.id), '[]') AS proof_files
       FROM payments p JOIN delegations d ON d.id = p.delegation_id
       LEFT JOIN attachments a ON a.id = p.proof_attachment_id LEFT JOIN accounts r ON r.id = p.reviewed_by_account_id
       WHERE ($1::text IS NULL OR p.status = $1) ORDER BY p.updated_at DESC LIMIT 300`,
      [status],
    )
    // What each registration comes to today, beside its invoice: the organisers can change one after the proof is in.
    const { fees } = await loadSettings(requireDb())
    res.json({ payments: camelizeRows(result.rows.map((p) => ({ ...p, fees_now: delegationFees(fees, p, p.fee_tier).total }))) })
  }))

  app.post('/api/admin/payments/:paymentId/approve', ...signedIn, requireRole('finance_admin'), asyncHandler(async (req, res) => {
    const approved = await withTransaction(async (client) => {
      const payment = (await client.query(
        `UPDATE payments SET status = 'approved', reviewed_at = now(), reviewed_by_account_id = $2, review_note = $3, updated_at = now(),
           receipt_number = COALESCE(receipt_number, 'IOL2027-R-' || lpad(nextval('receipt_number_seq')::text, 4, '0'))
         WHERE id = $1 AND status = 'awaiting_review' RETURNING *`,
        [req.params.paymentId, req.user.id, optionalString(req.body?.note)],
      )).rows[0]
      if (!payment) throw new HttpError(409, 'This payment is not waiting for review.')
      await client.query(`UPDATE delegations SET payment_status = 'approved', updated_at = now() WHERE id = $1`, [payment.delegation_id])
      await insertAudit(client, { actorAccountId: req.user.id, delegationId: payment.delegation_id, eventType: 'payment_approved', entityType: 'payment', entityId: payment.id, details: { receiptNumber: payment.receipt_number } })
      return payment
    })
    const d = (await query('SELECT country_territory, team_leader_email, national_representative_name, kind, registration_status FROM delegations WHERE id = $1', [approved.delegation_id])).rows[0]
    const { subject, html } = buildPaymentConfirmedEmail({
      countryTerritory: d.country_territory, fullName: d.national_representative_name, paymentReference: approved.payment_reference,
      amountPaid: approved.amount_due, currency: approved.currency || 'USD', receiptNumber: approved.receipt_number,
      travelUrl: `${portalUrl}/?step=travel`, paymentUrl: `${portalUrl}/?step=payment`, kind: d.kind,
      travelComplete: !(await missingTravel(approved.delegation_id, { strict: true })).length, submitted: d.registration_status !== 'draft',
    })
    // Awaited so Cloud Run does not slow it down after the response. A failed send is kept and tried again later.
    await sendEmail({ pool: requireDb(), to: d.team_leader_email, subject, html, purpose: 'payment_confirmed', delegationId: approved.delegation_id, retry: true })
      .catch((e) => console.error(e.message))
    await sendBadgesIfSettled(approved.delegation_id).catch((e) => console.error(e.message))
    res.json({ payment: camelizeRow(approved) })
  }))

  app.post('/api/admin/payments/:paymentId/reject', ...signedIn, requireRole('finance_admin'), asyncHandler(async (req, res) => {
    const note = requiredString(req.body.note, 'A reason for the Team Leader')
    const rejected = await withTransaction(async (client) => {
      const payment = (await client.query(
        `UPDATE payments SET status = 'rejected', reviewed_at = now(), reviewed_by_account_id = $2, review_note = $3, updated_at = now()
         WHERE id = $1 AND status = 'awaiting_review' RETURNING *`,
        [req.params.paymentId, req.user.id, note],
      )).rows[0]
      if (!payment) throw new HttpError(409, 'This payment is not waiting for review.')
      await client.query(`UPDATE delegations SET payment_status = 'rejected', updated_at = now() WHERE id = $1`, [payment.delegation_id])
      await insertAudit(client, { actorAccountId: req.user.id, delegationId: payment.delegation_id, eventType: 'payment_rejected', entityType: 'payment', entityId: payment.id, details: { note } })
      return payment
    })
    // The Team Leader hears straight away, with Finance's reason, rather than finding out on their next visit.
    const d = (await query('SELECT country_territory, team_leader_email, national_representative_name, kind FROM delegations WHERE id = $1', [rejected.delegation_id])).rows[0]
    const { subject, html } = buildProofReturnedEmail({
      countryTerritory: d.country_territory, fullName: d.national_representative_name, paymentReference: rejected.payment_reference, note, paymentUrl: `${portalUrl}/?step=payment`, kind: d.kind,
    })
    await sendEmail({ pool: requireDb(), to: d.team_leader_email, subject, html, purpose: 'payment_proof_returned', delegationId: rejected.delegation_id, retry: true })
      .catch((e) => console.error(e.message))
    res.json({ payment: camelizeRow(rejected) })
  }))

  /* People --------------------------------------------------------- */

  app.get('/api/admin/people', ...signedIn, requireRole('registration_admin', 'finance_admin', 'checkin_staff'), asyncHandler(async (req, res) => {
    const full = ['registration_admin', 'super_admin'].includes(req.user.role)
    const people = (await peopleRows()).map((row) => ({
      id: row.id, delegationId: row.delegation_id, displayName: row.display_name, badgeName: row.badge_name, role: row.role,
      countryTerritory: row.country_territory, teamName: row.team_name, stage: row.stage, checkedInAt: row.checked_in_at,
      registrationStatus: row.registration_status,
      // What is missing is only useful to (and only shown to) the registration team.
      ...(full ? { missingDetails: row.missing_details, needsGuardianConsent: row.needs_guardian_consent, hasGuardianConsent: row.has_guardian_consent } : {}),
    }))
    res.json({ people, stages: STAGES })
  }))

  app.get('/api/admin/welfare', ...signedIn, requireRole('welfare_staff', 'registration_admin'), asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT m.id, m.display_name, m.role, d.country_territory, m.gender_for_room_allocation, m.diet, m.food_allergy_notes,
         m.medical_accessibility_notes, m.contest_access_notes, m.mobile_whatsapp, m.room_type_preference, d.needs_accommodation
       FROM members m JOIN delegations d ON d.id = m.delegation_id ORDER BY d.country_territory, m.display_name`,
    )
    // The room and welfare requests made in Review and requests, one per registration.
    const requests = await query(`SELECT d.id, ${REGISTRATION_NAME} AS registration, d.country_territory, d.welfare_note FROM delegations d WHERE coalesce(trim(d.welfare_note), '') <> '' ORDER BY d.kind, 2`)
    // `no_room`: a volunteer who lives nearby and said so, for whom a room type means nothing.
    res.json({ people: camelizeRows(result.rows.map(({ needs_accommodation, ...m }) => ({ ...filterMember({ ...m, mobile_whatsapp: formatPhone(m.mobile_whatsapp) }, req.user.role), no_room: needs_accommodation === false }))), requests: camelizeRows(requests.rows) })
  }))

  /* Invitation codes ----------------------------------------------- */

  app.get('/api/admin/invites', ...signedIn, requireRole('registration_admin'), asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT i.*, a.email AS used_by_email,
         (SELECT d.id FROM delegations d WHERE d.invite_code_id = i.id AND NOT i.shared LIMIT 1) AS delegation_id,
         (SELECT count(*)::int FROM delegations d WHERE d.invite_code_id = i.id) AS registrations
       FROM invite_codes i LEFT JOIN accounts a ON a.id = i.used_by_account_id
       ORDER BY i.shared, i.country_territory, i.created_at`,
    )
    res.json({ invites: camelizeRows(result.rows) })
  }))

  // Every country's code that has not been used yet, as a PDF for the secretariat to pass on (meeting of 24 Dec 2026).
  app.get('/api/admin/invites/codes.pdf', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const invites = (await query(`SELECT country_territory, accredited_organisation, code FROM invite_codes WHERE status = 'active' AND NOT shared AND ${REAL_CODE} ORDER BY country_territory`)).rows
    if (!invites.length) throw new HttpError(404, 'There are no unused country codes to print.')
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: 'invite_codes_downloaded', entityType: 'invite_code', details: { count: invites.length } })
    res.set('Content-Type', 'application/pdf')
    res.set('Content-Disposition', `attachment; filename="IOL2027-invitation-codes-${bangkokTime(new Date()).slice(0, 10)}.pdf"`)
    res.send(await codesPdf({ invites, portalUrl }))
  }))

  app.post('/api/admin/invites', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    // One code shared by all jury members, and one by all volunteers (IOL Board, 16 Nov 2026): each person who is given
    // it creates their own account. Only one of each is active at a time, not counting the test codes.
    if (['jury', 'volunteer'].includes(req.body.kind)) {
      const kind = req.body.kind
      const name = kind === 'jury' ? 'IOL 2027 jury' : 'IOL 2027 volunteers'
      const created = await withTransaction(async (client) => {
        const taken = await client.query(`SELECT 1 FROM invite_codes WHERE kind = $1 AND status = 'active' AND ${REAL_CODE}`, [kind])
        if (taken.rowCount) throw new HttpError(409, `There is already an active ${kind} code. Revoke it first to make a new one.`)
        let inserted
        for (let attempt = 0; !inserted && attempt < 5; attempt++) {
          inserted = (await client.query(
            `INSERT INTO invite_codes (code, country_territory, status, created_by_account_id, fee_category, max_teams, kind, shared)
             VALUES ($1, $2, 'active', $3, 'accredited', 1, $4, true) ON CONFLICT (code) DO NOTHING RETURNING *`,
            [newInviteCode(), name, req.user.id, kind],
          )).rows[0]
        }
        if (!inserted) throw new HttpError(500, 'Could not create a unique code. Try again.')
        await insertAudit(client, { actorAccountId: req.user.id, eventType: 'invite_created', entityType: 'invite_code', entityId: inserted.id, details: { kind } })
        return inserted
      })
      return res.status(201).json({ invites: camelizeRows([created]) })
    }
    const list = Array.isArray(req.body.invites) ? req.body.invites : [req.body]
    if (!list.length || list.length > 100) throw new HttpError(400, 'Add between 1 and 100 countries at a time.')
    const rows = list.map((item, index) => {
      const where = list.length > 1 ? `Line ${index + 1}: ` : ''
      const country = typeof item.countryTerritory === 'string' ? item.countryTerritory.trim() : ''
      if (!country) throw new HttpError(400, `${where}Country or territory is required.`)
      const email = optionalString(item.contactEmail)?.toLowerCase() ?? null
      if (email && !isEmail(email)) throw new HttpError(400, `${where}“${email}” is not an email address.`)
      // Previous IOL hosts are recognised by name; a code for a country that is not accredited is chosen by hand.
      const category = feeCategories.includes(item.feeCategory) ? item.feeCategory : defaultFeeCategory(country)
      return { country, organisation: optionalString(item.accreditedOrganisation), email, category }
    })
    const names = rows.map((r) => r.country.toLowerCase())
    const repeated = names.filter((name, i) => names.indexOf(name) !== i)
    if (repeated.length) throw new HttpError(400, `Listed twice: ${[...new Set(repeated)].join(', ')}.`)
    const created = await withTransaction(async (client) => {
      const taken = (await client.query(`SELECT country_territory FROM invite_codes WHERE status IN ('active', 'used') AND NOT shared AND lower(country_territory) = ANY($1)`, [names])).rows
      if (taken.length) throw new HttpError(409, `These already have a code: ${taken.map((t) => t.country_territory).join(', ')}. Revoke the old code first.`)
      const out = []
      for (const row of rows) {
        let inserted
        for (let attempt = 0; !inserted && attempt < 5; attempt++) {
          inserted = (await client.query(
            `INSERT INTO invite_codes (code, country_territory, accredited_organisation, contact_email, status, created_by_account_id, fee_category, max_teams)
             VALUES ($1, $2, $3, $4, 'active', $5, $6, $7) ON CONFLICT (code) DO NOTHING RETURNING *`,
            [newInviteCode(), row.country, row.organisation, row.email, req.user.id, row.category, row.category === 'non_accredited' ? 1 : 2],
          )).rows[0]
        }
        if (!inserted) throw new HttpError(500, 'Could not create a unique code. Try again.')
        await insertAudit(client, { actorAccountId: req.user.id, eventType: 'invite_created', entityType: 'invite_code', entityId: inserted.id, details: { country: row.country } })
        out.push(inserted)
      }
      return out
    })
    res.status(201).json({ invites: camelizeRows(created) })
  }))

  app.patch('/api/admin/invites/:inviteId', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const invite = (await query('SELECT * FROM invite_codes WHERE id = $1', [req.params.inviteId])).rows[0]
    if (!invite) throw new HttpError(404, 'Invitation code not found.')
    // The fee rate can change after the code is used: it moves to the country's registration, and an invoice not
    // paid yet is worked out again.
    if ('feeCategory' in req.body) {
      const category = req.body.feeCategory
      if (!feeCategories.includes(category)) throw new HttpError(400, 'Choose a fee rate.')
      const result = await withTransaction(async (client) => {
        const row = (await client.query(`UPDATE invite_codes SET fee_category = $1, max_teams = $2, updated_at = now() WHERE id = $3 RETURNING *`, [category, category === 'non_accredited' ? 1 : 2, invite.id])).rows[0]
        const d = (await client.query('SELECT * FROM delegations WHERE invite_code_id = $1 FOR UPDATE', [invite.id])).rows[0]
        if (d) {
          if (category === 'non_accredited' && d.number_of_teams > 1) throw new HttpError(409, `${d.country_territory} has registered two teams; a country that is not accredited can register one. Ask the national representative to change it first.`)
          const updated = (await client.query('UPDATE delegations SET fee_category = $1, updated_at = now() WHERE id = $2 RETURNING *', [category, d.id])).rows[0]
          const { fees } = await loadSettings(client)
          const open = (await client.query(`SELECT id, fee_tier FROM payments WHERE delegation_id = $1 AND status IN ('awaiting_proof', 'rejected')`, [d.id])).rows
          for (const p of open) await client.query('UPDATE payments SET amount_due = $1, updated_at = now() WHERE id = $2', [delegationFees(fees, updated, p.fee_tier).total, p.id])
        }
        await insertAudit(client, { actorAccountId: req.user.id, delegationId: d?.id ?? null, eventType: 'invite_fee_rate_changed', entityType: 'invite_code', entityId: invite.id, details: { feeCategory: category } })
        return row
      })
      return res.json({ invite: camelizeRow(result) })
    }
    if (invite.status === 'used') throw new HttpError(409, 'This code has been used to create an account and cannot be changed.')
    const status = req.body.status ?? invite.status
    if (!['active', 'revoked'].includes(status)) throw new HttpError(400, 'Status must be active or revoked.')
    if (status === 'active' && invite.status === 'revoked') {
      const other = await query(`SELECT 1 FROM invite_codes WHERE id <> $1 AND status IN ('active', 'used') AND lower(country_territory) = lower($2)`, [invite.id, invite.country_territory])
      if (other.rowCount) throw new HttpError(409, invite.shared ? `There is already another active ${invite.kind} code.` : 'This country already has another active or used code.')
    }
    const email = 'contactEmail' in req.body ? optionalString(req.body.contactEmail)?.toLowerCase() ?? null : invite.contact_email
    if (email && !isEmail(email)) throw new HttpError(400, 'Enter a valid contact email.')
    const organisation = 'accreditedOrganisation' in req.body ? optionalString(req.body.accreditedOrganisation) : invite.accredited_organisation
    const row = (await query(
      `UPDATE invite_codes SET status = $1, contact_email = $2, accredited_organisation = $3, updated_at = now() WHERE id = $4 RETURNING *`,
      [status, email, organisation, invite.id],
    )).rows[0]
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: status !== invite.status ? `invite_${status === 'revoked' ? 'revoked' : 'reactivated'}` : 'invite_updated', entityType: 'invite_code', entityId: invite.id })
    res.json({ invite: camelizeRow(row) })
  }))

  // "Registration is open" (IOL Board, 16 Nov 2026): every country's invitation not sent yet, to its official contact.
  app.post('/api/admin/invites/send-all', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const due = (await query(`SELECT * FROM invite_codes WHERE status = 'active' AND NOT shared AND contact_email IS NOT NULL AND sent_at IS NULL ORDER BY country_territory`)).rows
    let sent = 0
    const failed = []
    for (const invite of due) {
      try { if ((await sendInvite(invite, req.user.id)).emailSent) sent++ } catch (error) { failed.push(`${invite.country_territory}: ${error.message}`) }
    }
    res.json({ due: due.length, sent, failed })
  }))

  app.post('/api/admin/invites/:inviteId/send', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const invite = (await query('SELECT * FROM invite_codes WHERE id = $1', [req.params.inviteId])).rows[0]
    if (!invite) throw new HttpError(404, 'Invitation code not found.')
    const result = await sendInvite(invite, req.user.id)
    res.json({ invite: camelizeRow(result.invite), emailSent: result.emailSent })
  }))

  /* Exports -------------------------------------------------------- */

  // One CSV per job, each with one row per thing (person, country, invoice, trip, scan) and plain values, so it can be
  // filtered, cleaned or charted as it is: dates as YYYY-MM-DD, times in Bangkok time, yes/no, codes rather than prose.
  // Every staff role can download every file (the organisers' call, 30 Oct 2026); each download is in the activity log.
  const memberOrder = `CASE m.role WHEN 'team_leader' THEN 0 WHEN 'contestant' THEN 1 ELSE 2 END`
  const singleRoom = (row) => (row.role === 'contestant' ? '' : row.room_type_preference === 'single' ? 'yes' : row.room_type_preference ? 'no' : '')
  const singleRoomTotal = (row) => singleRoomCount(row.single_rooms)
  // Each person's own arrival and departure dates, from the trips they are on (the stay dates were removed, 17 Nov 2026).
  const peopleBase = `SELECT m.*, d.country_territory, d.fee_category, d.kind, d.welfare_note, d.needs_accommodation, t.name AS team_name,
      t.contest_language AS team_contest_language,
      (SELECT min(tr.local_date) FROM travel_records tr JOIN travel_record_people trp ON trp.travel_record_id = tr.id WHERE trp.member_id = m.id AND tr.direction = 'arrival') AS arrival_date,
      (SELECT max(tr.local_date) FROM travel_records tr JOIN travel_record_people trp ON trp.travel_record_id = tr.id WHERE trp.member_id = m.id AND tr.direction = 'departure') AS departure_date
    FROM members m JOIN delegations d ON d.id = m.delegation_id LEFT JOIN teams t ON t.id = m.team_id`
  const yesNo = (value) => (value === true ? 'yes' : value === false ? 'no' : '')
  const dietText = (row) => (row.diet ?? []).join('; ')
  // Asked of jury members, their observers and volunteers only, so a country's people have no answer.
  const livesHere = (row) => (row.kind === 'country' ? '' : yesNo(row.lives_in_thailand))

  const exportsByKind = {
    people: {
      columns: [['country_territory', 'Country'], ['team_name', 'Team'], ['role', 'Role'], ['display_name', 'Display name'], ['badge_name', 'Badge name'],
        ['official_name', 'Official name'], ['id_document_text', 'ID document'], ['passport_name', 'Name on passport or ID card'], ['passport_number', 'Passport or ID card number'], ['passport_nationality', 'Nationality'],
        ['date_of_birth', 'Date of birth'], ['gender_for_room_allocation', 'Gender (rooming)'], ['exam_language', 'Individual contest language'], ['tshirt_size', 'T-shirt'],
        ['contest_access_text', 'Contest accessibility requirements'], ['contest_access_notes', 'Contest accessibility details'],
        ['polo_size', 'Polo'], ['mobile_whatsapp', 'Phone (WhatsApp)'], ['email', 'Email'], ['lives_here', 'Lives in Thailand'], ['single_room', 'Single room'], ['diet_text', 'Food'], ['food_allergy_notes', 'Food details'],
        ['medical_accessibility_notes', 'Medical or accessibility'], ['photo_consent_text', 'Consents (signed form)'],
        ['needs_guardian_consent', 'Needs guardian consent'], ['has_guardian_consent', 'Guardian consent uploaded'], ['stage', 'Status'], ['missing_details', 'Missing details']],
      rows: async () => (await peopleRows()).map((row) => ({ ...row, id_document_text: row.id_document === 'thai_id' ? 'Thai ID card' : 'Passport', lives_here: livesHere(row), single_room: singleRoom(row), diet_text: dietText(row), photo_consent_text: yesNo(row.photo_consent), contest_access_text: yesNo(row.contest_access_needs) })),
    },
    // Names and progress only: what Finance and the check-in desk see in People.
    people_status: {
      columns: [['country_territory', 'Country'], ['team_name', 'Team'], ['role', 'Role'], ['display_name', 'Display name'], ['badge_name', 'Badge name'],
        ['stage', 'Status'], ['badge_status', 'Badge'], ['checked_in_at', 'First checked in at']],
      rows: peopleRows,
    },
    delegations: {
      columns: [['country_territory', 'Country'], ['kind', 'Registration for'], ['accredited_organisation', 'Organisation'], ['fee_category', 'Fee rate'], ['national_representative_name', 'National representative'],
        ['team_leader_email', 'Account email'], ['mobile_whatsapp', 'Phone'], ['representative_leads', 'Representative is Team Leader of'], ['number_of_teams', 'Teams'], ['number_of_observers', 'Observers'],
        ['single_room_total', 'Single rooms'], ['needs_room', 'Needs a hotel room'], ['people', 'People entered'], ['registration_status', 'Registration'], ['payment_status', 'Payment'], ['travel_status', 'Travel'],
        ['welfare_note', 'Room and welfare requests'], ['dress_code_acknowledged_at', 'Dress code confirmed at'], ['insurance_acknowledged_at', 'Insurance notice confirmed at'],
        ['submitted_at', 'Submitted at']],
      rows: async () => (await query(`SELECT d.*, ${PAYMENT_STATUS} AS payment_status, ${TRAVEL_STATUS} AS travel_status, (SELECT count(*)::int FROM members m WHERE m.delegation_id = d.id) AS people,
          (SELECT m.mobile_whatsapp FROM members m WHERE m.delegation_id = d.id AND m.role = d.kind LIMIT 1) AS own_phone,
          (SELECT t.name FROM teams t WHERE t.delegation_id = d.id ORDER BY t.code OFFSET COALESCE(d.representative_team, 0) LIMIT 1) AS rep_team_name
        FROM delegations d ORDER BY d.kind, d.country_territory, d.national_representative_name, d.created_at`))
        .rows.map((row) => ({ ...row, ...(row.kind === 'country' ? {} : { fee_category: null, mobile_whatsapp: row.own_phone }), single_room_total: singleRoomTotal(row), needs_room: row.kind === 'country' ? 'yes' : yesNo(row.needs_accommodation), representative_leads: row.representative_team === null || row.representative_team === undefined ? '' : row.rep_team_name ?? '' })),
    },
    // Numbers only, no names or contacts: for committee members charting progress.
    summary: {
      columns: [['country_territory', 'Country'], ['fee_category', 'Fee rate'], ['number_of_teams', 'Teams'], ['number_of_observers', 'Observers declared'],
        ['single_room_total', 'Single rooms'], ['contestants', 'Contestants entered'], ['team_leaders', 'Team Leaders entered'], ['observers', 'Observers entered'],
        ['registration_status', 'Registration'], ['payment_status', 'Payment'], ['travel_status', 'Travel'], ['amount_due', 'Amount due (USD)'],
        ['badges_issued', 'Badges issued'], ['checked_in', 'People checked in']],
      rows: async () => (await query(
        `SELECT d.*, ${PAYMENT_STATUS} AS payment_status, ${TRAVEL_STATUS} AS travel_status,
           (SELECT count(*)::int FROM members m WHERE m.delegation_id = d.id AND m.role = 'contestant') AS contestants,
           (SELECT count(*)::int FROM members m WHERE m.delegation_id = d.id AND m.role = 'team_leader') AS team_leaders,
           (SELECT count(*)::int FROM members m WHERE m.delegation_id = d.id AND m.role = 'observer') AS observers,
           (SELECT p.amount_due FROM payments p WHERE p.delegation_id = d.id ORDER BY p.created_at DESC LIMIT 1) AS amount_due,
           (SELECT count(*)::int FROM badge_credentials bc JOIN members m ON m.id = bc.member_id WHERE m.delegation_id = d.id AND bc.status = 'active') AS badges_issued,
           (SELECT count(DISTINCT ce.member_id)::int FROM check_in_events ce JOIN members m ON m.id = ce.member_id WHERE m.delegation_id = d.id AND ce.result = 'accepted') AS checked_in
         FROM delegations d ORDER BY d.country_territory, d.national_representative_name, d.created_at`,
      )).rows.map((row) => ({ ...row, single_room_total: singleRoomTotal(row) })),
    },
    payments: {
      // A jury member or volunteer has no country of their own here, so the file also says who registered.
      columns: [['country_territory', 'Country'], ['kind', 'Registration for'], ['national_representative_name', 'Registered by'], ['fee_category', 'Fee rate'], ['invoice_number', 'Invoice number'], ['payment_reference', 'Payment reference'], ['receipt_number', 'Receipt number'],
        ['status', 'Status'], ['amount_due', 'Amount'], ['currency', 'Currency'], ['fee_tier', 'Fee tier'], ['invoice_count', 'Invoices'], ['invoice_recipient_name', 'Invoice recipient'],
        ['invoice_recipient_tin', 'Recipient TIN'], ['invoice_recipient_address', 'Invoice address'], ['review_note', 'Review note'], ['reviewed_by_name', 'Reviewed by'],
        ['reviewed_at', 'Reviewed at'], ['created_at', 'Invoice saved at'], ['updated_at', 'Last change']],
      rows: async () => (await query(
        `SELECT p.*, d.country_territory, d.kind, d.national_representative_name, d.fee_category, r.full_name AS reviewed_by_name FROM payments p JOIN delegations d ON d.id = p.delegation_id
         LEFT JOIN accounts r ON r.id = p.reviewed_by_account_id ORDER BY d.country_territory, d.national_representative_name, d.created_at, p.created_at`,
      )).rows.map((row) => (row.kind === 'country' ? row : { ...row, fee_category: null, fee_tier: null })),
    },
    // One row per invoice: a split payment has one row for each payer and amount.
    invoices: {
      columns: [['country_territory', 'Country'], ['kind', 'Registration for'], ['national_representative_name', 'Registered by'], ['invoice', 'Invoice number'], ['part', 'Part'], ['payer', 'Payer'], ['payer_tin', 'Payer TIN'], ['payer_address', 'Payer address'],
        ['amount', 'Amount'], ['currency', 'Currency'], ['payment_reference', 'Payment reference'], ['status', 'Payment status'], ['fee_tier', 'Fee tier'], ['due_date', 'Due date']],
      rows: async () => {
        const { fees } = await loadSettings(requireDb())
        const payments = (await query(`SELECT p.*, d.country_territory, d.kind, d.national_representative_name FROM payments p JOIN delegations d ON d.id = p.delegation_id ORDER BY d.country_territory, d.national_representative_name, d.created_at, p.created_at`)).rows
        return payments.flatMap((p) => {
          const due = dueDateFor(fees, p.fee_tier, p.kind)
          const base = { country_territory: p.country_territory, kind: p.kind, national_representative_name: p.national_representative_name, currency: p.currency, payment_reference: p.payment_reference, status: p.status, fee_tier: p.kind === 'country' ? p.fee_tier : null, due_date: due }
          const parts = p.invoice_splits?.length ? p.invoice_splits : [{ recipientName: p.invoice_recipient_name, recipientTin: p.invoice_recipient_tin, recipientAddress: p.invoice_recipient_address, amount: p.amount_due }]
          return parts.map((part, i) => ({
            ...base, invoice: parts.length > 1 ? `${p.invoice_number}-${i + 1}` : p.invoice_number, part: `${i + 1} of ${parts.length}`,
            payer: part.recipientName, payer_tin: part.recipientTin, payer_address: part.recipientAddress, amount: Number(part.amount).toFixed(2),
          }))
        })
      },
    },
    travel: {
      columns: [['country_territory', 'Country'], ['direction', 'Direction'], ['local_date', 'Date'], ['local_time', 'Time'], ['transport', 'Transfer'], ['travel_point', 'Airport'],
        ['flight_service_number', 'Flight'], ['people_count', 'Number of people'], ['people', 'People'], ['loc_pickup_time', 'Pickup time'], ['loc_transport_group', 'Bus group'], ['loc_meeting_point_note', 'Meeting point']],
      rows: async () => (await query(
        `SELECT tr.*, d.country_territory, COALESCE(array_agg(m.display_name ORDER BY m.display_name) FILTER (WHERE m.id IS NOT NULL), '{}') AS people,
           count(m.id)::int AS people_count
         FROM travel_records tr JOIN delegations d ON d.id = tr.delegation_id
         LEFT JOIN travel_record_people trp ON trp.travel_record_id = tr.id LEFT JOIN members m ON m.id = trp.member_id
         GROUP BY tr.id, d.country_territory ORDER BY tr.local_date NULLS LAST, tr.local_time NULLS LAST, d.country_territory`,
      )).rows,
    },
    checkins: {
      columns: [['scanned_at', 'Scanned at'], ['checkpoint', 'Checkpoint'], ['result', 'Result'], ['display_name', 'Person'], ['role', 'Role'], ['country_territory', 'Country or assignment'], ['scanned_by', 'Scanned by']],
      // Delegation members and event staff (staff, guides, volunteers, guests) alike.
      rows: async () => (await query(
        `SELECT ce.*, COALESCE(m.display_name, s.full_name) AS display_name, COALESCE(m.role, s.category) AS role,
           COALESCE(d.country_territory, s.assignment) AS country_territory, a.full_name AS scanned_by
         FROM check_in_events ce LEFT JOIN members m ON m.id = ce.member_id LEFT JOIN delegations d ON d.id = m.delegation_id
         LEFT JOIN event_staff s ON s.id = ce.staff_id LEFT JOIN accounts a ON a.id = ce.scanned_by_account_id ORDER BY ce.scanned_at DESC`,
      )).rows,
    },
    welfare: {
      columns: [['country_territory', 'Country'], ['display_name', 'Person'], ['role', 'Role'], ['team_name', 'Team'], ['diet_text', 'Food'], ['food_allergy_notes', 'Food details'],
        ['medical_accessibility_notes', 'Medical or accessibility'], ['contest_access_notes', 'Contest accessibility details'], ['mobile_whatsapp', 'Phone (WhatsApp)'], ['photo_consent_text', 'Consents (signed form)']],
      rows: async () => (await query(`${peopleBase} ORDER BY d.country_territory, ${memberOrder}, m.display_name`)).rows.map((row) => ({ ...row, diet_text: dietText(row), photo_consent_text: yesNo(row.photo_consent) })),
    },
    // Who sleeps where: for the accommodation and welfare teams planning rooms.
    rooming: {
      columns: [['country_territory', 'Country'], ['display_name', 'Person'], ['role', 'Role'], ['team_name', 'Team'], ['gender_for_room_allocation', 'Gender (rooming)'],
        ['single_room', 'Single room'], ['under_20', 'Under 20 at the event'], ['welfare_note', 'Room and welfare requests (country)'],
        ['arrival_date', 'Arrives'], ['departure_date', 'Leaves'], ['lives_here', 'Lives in Thailand']],
      rows: async () => {
        const { guardianConsent } = await loadSettings(requireDb())
        // Only people who need a room: a volunteer who said they do not is left out. Minors under Thai law are under 20.
        return (await query(`${peopleBase} WHERE d.needs_accommodation IS NOT FALSE ORDER BY d.country_territory, ${memberOrder}, m.gender_for_room_allocation, m.display_name`)).rows.map((row) => ({
          ...row, single_room: singleRoom(row), lives_here: livesHere(row),
          under_20: row.date_of_birth ? (ageOn(row.date_of_birth, guardianConsent.referenceDate) < 20 ? 'yes' : 'no') : '',
        }))
      },
    },
    // Contestants, their contest languages and accessibility requirements, for the Jury and the Problem Committee.
    contestants: {
      columns: [['country_territory', 'Country'], ['team_name', 'Team'], ['display_name', 'Display name'], ['official_name', 'Official name'],
        ['exam_language', 'Individual contest language'], ['team_contest_language', 'Team contest language'],
        ['contest_access_text', 'Contest accessibility requirements'], ['contest_access_notes', 'Contest accessibility details']],
      rows: async () => (await query(`${peopleBase} WHERE m.role = 'contestant' ORDER BY d.country_territory, t.name NULLS LAST, m.display_name`)).rows
        .map((row) => ({ ...row, contest_access_text: yesNo(row.contest_access_needs) })),
    },
    // One row per team, for the Jury coordinator (IOL Board, 21 Dec 2026): which countries have registered, the
    // languages each has chosen, and how many contestants need something for the contests.
    contest: {
      columns: [['country_territory', 'Country'], ['registration_status', 'Registration'], ['payment_status', 'Payment'], ['team_name', 'Team'],
        ['team_leader', 'Team Leader'], ['team_leader_phone', 'Team Leader’s phone (WhatsApp)'], ['team_contest_language', 'Team contest language'], ['contestants', 'Contestants entered'], ['individual_languages', 'Individual contest languages'],
        ['with_access_needs', 'Contestants with accessibility requirements']],
      rows: async () => contestRows(),
    },
    // One row per person, each observer after their jury member, for the Jury coordinator (meeting of 22 Dec 2026).
    jury: {
      columns: [['name', 'Name'], ['role', 'Role'], ['with', 'Comes with'], ['official_name', 'Official name'], ['email', 'Email'], ['phone', 'Phone (WhatsApp)'],
        ['lives_here', 'Lives in Thailand'], ['arrival_date', 'Arrival date'], ['arrival_time', 'Arrival time'], ['arrival_flight', 'Arrival flight'], ['departure_date', 'Departure date'],
        ['departure_time', 'Departure time'], ['departure_flight', 'Departure flight'], ['registration_status', 'Registration']],
      rows: async () => (await signedUp('jury')).flatMap((j) => {
        const row = (p, role, withName) => ({
          name: p.name ?? '', role, with: withName, official_name: p.officialName ?? '', email: p.email ?? '', phone: p.phone ?? '', lives_here: yesNo(p.livesInThailand), registration_status: j.registrationStatus,
          arrival_date: p.arrival?.date ?? '', arrival_time: p.arrival?.time ?? '', arrival_flight: p.arrival?.flight ?? '',
          departure_date: p.departure?.date ?? '', departure_time: p.departure?.time ?? '', departure_flight: p.departure?.flight ?? '',
        })
        return [row(j, 'Jury member', ''), ...j.observers.map((o) => row(o, 'Observer', j.name ?? ''))]
      }),
    },
  }
  // The Jury coordinator downloads only these (IOL Board, 21 Dec 2026): no passports or health details, and contacts for
  // the jury, their observers and the Team Leaders only (22 Dec 2026).
  const JURY_EXPORTS = ['contest', 'contestants', 'jury']
  const exportAllowed = (role, kind) => role !== 'jury_coordinator' || JURY_EXPORTS.includes(kind)

  app.get('/api/admin/exports', ...signedIn, requireRole(...STAFF_ROLES), (req, res) => {
    res.json({ kinds: Object.keys(exportsByKind).filter((kind) => exportAllowed(req.user.role, kind)) })
  })

  app.get('/api/admin/exports/:kind', ...signedIn, requireRole(...STAFF_ROLES), asyncHandler(async (req, res) => {
    const spec = exportsByKind[req.params.kind]
    if (!spec) throw new HttpError(404, 'Unknown export.')
    if (!exportAllowed(req.user.role, req.params.kind)) throw new HttpError(403, 'Your role does not allow this.')
    const rows = await spec.rows()
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: 'export_downloaded', entityType: 'export', details: { kind: req.params.kind, rows: rows.length } })
    sendCsv(res, req.params.kind, spec.columns, rows)
  }))

  /* Activity log --------------------------------------------------- */

  /** ?limit and ?offset for the logs: 50 a page unless asked for fewer (or up to `max`). */
  const page = (q, max) => ({
    limit: Math.min(max, Math.max(1, Number.parseInt(q.limit, 10) || 50)),
    offset: Math.max(0, Number.parseInt(q.offset, 10) || 0),
  })

  app.get('/api/admin/audit', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const delegationId = optionalString(req.query.delegationId)
    if (delegationId && !/^[0-9a-f-]{36}$/i.test(delegationId)) throw new HttpError(400, 'Unknown delegation.')
    const eventType = optionalString(req.query.eventType)
    // The back-office home shows only the latest few; the Activity log pages through 50 at a time.
    const { limit, offset } = page(req.query, 300)
    const filters = 'WHERE ($1::uuid IS NULL OR e.delegation_id = $1) AND ($2::text IS NULL OR e.event_type = $2)'
    const [result, count] = await Promise.all([
      query(
        `SELECT e.id, e.event_type, e.entity_type, e.entity_id, e.details, e.created_at, e.delegation_id,
           a.full_name AS actor_name, COALESCE(a.username, a.email) AS actor_email, a.role AS actor_role, ${REGISTRATION_NAME} AS registration, d.kind, d.country_territory
         FROM audit_events e LEFT JOIN accounts a ON a.id = e.actor_account_id LEFT JOIN delegations d ON d.id = e.delegation_id
         ${filters} ORDER BY e.created_at DESC LIMIT $3 OFFSET $4`,
        [delegationId, eventType, limit, offset],
      ),
      query(`SELECT count(*)::int AS total FROM audit_events e ${filters}`, [delegationId, eventType]),
    ])
    res.json({ events: camelizeRows(result.rows), total: count.rows[0].total })
  }))

  // `?show=unsent`: only emails being tried again or given up on.
  const deliveryColumns = `id, recipient_email, purpose, subject, status, error_message, attempts, next_attempt_at, sent_at, created_at,
    (message IS NOT NULL AND status IN ('retrying', 'failed')) AS can_retry`

  app.get('/api/admin/email-deliveries', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const { limit, offset } = page(req.query, 200)
    const filter = req.query.show === 'unsent' ? `WHERE status IN ('retrying', 'failed')` : ''
    const [result, count] = await Promise.all([
      query(`SELECT ${deliveryColumns} FROM email_deliveries ${filter} ORDER BY created_at DESC LIMIT $1 OFFSET $2`, [limit, offset]),
      query(`SELECT count(*)::int AS total FROM email_deliveries ${filter}`),
    ])
    res.json({ deliveries: camelizeRows(result.rows), total: count.rows[0].total })
  }))

  // Try again: one more attempt now at an email kept for retrying. Answers with the email as it now stands: sent, to
  // be tried again later, or failed (with the reason).
  app.post('/api/admin/email-deliveries/:deliveryId/retry', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const id = req.params.deliveryId
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Email not found.')
    // retryEmail is null when there was nothing to attempt, and throws when the attempt failed for good.
    const attempted = await retryEmail(requireDb(), id).then(Boolean, () => true)
    if (!attempted) throw new HttpError(409, 'This email cannot be sent again. It may have gone out already.')
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: 'email_retried', entityType: 'email', entityId: id })
    res.json({ delivery: camelizeRow((await query(`SELECT ${deliveryColumns} FROM email_deliveries WHERE id = $1`, [id])).rows[0]) })
  }))

  /* Settings ------------------------------------------------------- */

  app.get('/api/admin/settings', ...signedIn, requireRole('finance_admin', 'registration_admin'), asyncHandler(async (_req, res) => {
    const settings = await loadSettings(requireDb())
    // An example invoice so the effect of a change is visible before saving.
    res.json({ ...settings, example: exampleFees(settings.fees) })
  }))

  const saveSetting = async (req, key, value) => {
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO settings (key, value, updated_by_account_id, updated_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by_account_id = EXCLUDED.updated_by_account_id, updated_at = now()`,
        [key, value, req.user.id],
      )
      await insertAudit(client, { actorAccountId: req.user.id, eventType: 'settings_updated', entityType: 'settings', details: { key, value } })
    })
  }

  // The settings forms send only what was changed, laid over what is saved: a page left open sent every field and undid
  // what a colleague had saved since (23 Dec 2026). The bank account and the table of team fees each travel whole.
  app.put('/api/admin/settings/fees', ...signedIn, requireRole('finance_admin'), asyncHandler(async (req, res) => {
    let fees
    try { fees = cleanFees({ ...(await loadSettings(requireDb())).fees, ...req.body }) } catch (error) { throw new HttpError(400, error.message) }
    await saveSetting(req, 'fees', fees)
    // Invoices that have not been paid yet follow the new fees; paid or under-review ones keep their amount. One whose
    // proof Finance returned keeps its tier: the fee is set by the day the proof was received.
    const open = (await query(
      `SELECT p.id AS payment_id, p.status AS payment_state, p.fee_tier AS payment_tier, d.* FROM payments p JOIN delegations d ON d.id = p.delegation_id WHERE p.status IN ('awaiting_proof', 'rejected')`,
    )).rows
    for (const p of open) {
      const due = delegationFees(fees, p, p.payment_state === 'rejected' ? p.payment_tier : undefined)
      await query('UPDATE payments SET amount_due = $1, fee_tier = $2, updated_at = now() WHERE id = $3', [due.total, due.tier, p.payment_id])
    }
    const settings = await loadSettings(requireDb())
    res.json({ ...settings, example: exampleFees(settings.fees), recalculated: open.length })
  }))

  // Who invoices come from and the bank account they ask for. Saving applies to every invoice from then on,
  // including ones already sent: a Team Leader who downloads theirs again gets the new details.
  app.put('/api/admin/settings/invoice', ...signedIn, requireRole('finance_admin'), asyncHandler(async (req, res) => {
    let invoice
    try { invoice = cleanInvoice({ ...(await loadSettings(requireDb())).invoice, ...req.body }) } catch (error) { throw new HttpError(400, error.message) }
    await saveSetting(req, 'invoice', invoice)
    res.json(await loadSettings(requireDb()))
  }))

  // A sample invoice with the saved settings, so Finance can check the layout before any country has one.
  app.get('/api/admin/settings/invoice-sample', ...signedIn, requireRole('finance_admin', 'registration_admin'), asyncHandler(async (_req, res) => {
    const settings = await loadSettings(requireDb())
    const pdf = await invoicePdf({
      delegation: { country_territory: 'Sampleland', accredited_organisation: 'Sampleland Linguistics Olympiad' },
      payment: {
        invoice_number: 'IOL2027/0', invoice_recipient_name: 'Sampleland Linguistics Olympiad', invoice_recipient_tin: '12-3456789',
        invoice_recipient_address: '1 Example Street, Sample City 10000, Sampleland', invoice_count: 1, payment_reference: 'SAM-IOL2027-0000',
      },
      fees: exampleFees(settings.fees),
      invoice: settings.invoice,
    })
    res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="IOL2027-invoice-sample.pdf"').send(pdf)
  }))

  // Deadlines shown beside the steps, the hotel nights provided, the pickup times and the royal reception's dress code.
  app.put('/api/admin/settings/event', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    let event
    try { event = cleanEvent({ ...(await loadSettings(requireDb())).event, ...req.body }) } catch (error) { throw new HttpError(400, error.message) }
    await saveSetting(req, 'event', event)
    res.json(await loadSettings(requireDb()))
  }))

  /* Transport ------------------------------------------------------ */

  // Every arrival or departure, by day and time, with who is on it: the transport team plans buses from it and sets
  // each trip's pickup time, bus group and meeting point (IOL Board, 16 Nov 2026).
  app.get('/api/admin/transport', ...signedIn, requireRole('registration_admin', 'welfare_staff', 'viewer'), asyncHandler(async (req, res) => {
    const direction = req.query.direction === 'departure' ? 'departure' : 'arrival'
    const rows = (await query(
      `SELECT tr.id, tr.direction, tr.transport, tr.travel_point, tr.flight_service_number, tr.local_date, tr.local_time, tr.loc_pickup_time,
         tr.loc_transport_group, tr.loc_meeting_point_note, ${PLAN_OUTDATED} AS plan_outdated, d.id AS delegation_id, d.country_territory, d.kind, d.pickup_emailed_at,
         COALESCE(array_agg(m.display_name ORDER BY m.display_name) FILTER (WHERE m.id IS NOT NULL), '{}') AS people
       FROM travel_records tr JOIN delegations d ON d.id = tr.delegation_id
       LEFT JOIN travel_record_people trp ON trp.travel_record_id = tr.id LEFT JOIN members m ON m.id = trp.member_id
       WHERE tr.direction = $1 GROUP BY tr.id, d.id ORDER BY tr.local_date NULLS LAST, tr.local_time NULLS LAST, d.country_territory`,
      [direction],
    )).rows
    // Jury members, observers and volunteers who live in Thailand have no trips: named, so nobody looks for their flight.
    const residents = (await query(
      `SELECT m.display_name AS name, d.kind, m.role FROM members m JOIN delegations d ON d.id = m.delegation_id WHERE m.lives_in_thailand ORDER BY m.display_name`,
    )).rows
    res.json({ trips: camelizeRows(rows), residents: camelizeRows(residents) })
  }))

  app.patch('/api/admin/travel/:travelRecordId', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const time = optionalString(req.body.pickupTime)
    if (time && !/^\d{2}:\d{2}$/.test(time)) throw new HttpError(400, 'Enter the pickup time as hours and minutes, such as 14:30.')
    const row = (await query(
      // Saving says the plan fits the flight as it is now, also when nothing else on it changed.
      `UPDATE travel_records tr SET loc_pickup_time = $1, loc_transport_group = $2, loc_meeting_point_note = $3, loc_planned_for = ${TRIP_NOW}, updated_at = now() WHERE id = $4 RETURNING *`,
      [time, optionalString(req.body.transportGroup), optionalString(req.body.meetingPoint), req.params.travelRecordId],
    )).rows[0]
    if (!row) throw new HttpError(404, 'Trip not found.')
    await insertAudit(requireDb(), { actorAccountId: req.user.id, delegationId: row.delegation_id, eventType: 'transport_planned', entityType: 'travel_record', entityId: row.id })
    res.json({ trip: camelizeRow(row) })
  }))

  // Emails each delegation whose trips have a pickup time its transfers. Only those whose plan changed since their last
  // email are sent again, so this can be pressed after every round of planning.
  app.post('/api/admin/transport/send', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    const due = (await query(
      `SELECT d.* FROM delegations d WHERE EXISTS (SELECT 1 FROM travel_records tr WHERE tr.delegation_id = d.id AND tr.transport = 'organisers' AND tr.loc_pickup_time IS NOT NULL AND NOT ${PLAN_OUTDATED}
         AND (d.pickup_emailed_at IS NULL OR tr.updated_at > d.pickup_emailed_at)) ORDER BY d.country_territory`,
    )).rows
    let sent = 0
    for (const d of due) {
      const trips = (await query(
        `SELECT tr.*, ${PLAN_OUTDATED} AS plan_outdated, COALESCE(string_agg(m.display_name, ', ' ORDER BY m.display_name), '') AS people FROM travel_records tr
         LEFT JOIN travel_record_people trp ON trp.travel_record_id = tr.id LEFT JOIN members m ON m.id = trp.member_id
         WHERE tr.delegation_id = $1 AND tr.transport = 'organisers' GROUP BY tr.id ORDER BY tr.direction, tr.local_date, tr.local_time`,
        [d.id],
      )).rows.map((t) => ({
        direction: t.direction, date: t.local_date ? new Date(t.local_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : 'Date to follow',
        flight: t.flight_service_number, people: t.people,
        // A flight changed after it was planned waits for its new time rather than going out with the old one.
        ...(t.plan_outdated ? {} : { pickupTime: t.loc_pickup_time?.slice(0, 5), group: t.loc_transport_group, meeting: t.loc_meeting_point_note }),
      }))
      const { subject, html } = buildPickupEmail({ fullName: d.national_representative_name, countryTerritory: d.country_territory, trips, url: `${portalUrl}/?step=travel`, kind: d.kind })
      await sendEmail({ pool: requireDb(), to: d.team_leader_email, subject, html, purpose: 'pickup_schedule', delegationId: d.id, retry: true })
      await query('UPDATE delegations SET pickup_emailed_at = now() WHERE id = $1', [d.id])
      sent++
    }
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: 'pickup_schedule_sent', entityType: 'transport', details: { sent } })
    res.json({ sent })
  }))

  app.put('/api/admin/settings/guardian-consent', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    let policy
    try { policy = cleanGuardianConsent(req.body) } catch (error) { throw new HttpError(400, error.message) }
    await saveSetting(req, 'guardianConsent', policy)
    res.json(await loadSettings(requireDb()))
  }))

  app.put('/api/admin/settings/badges', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    let badges
    try { badges = cleanBadgeSettings(req.body) } catch (error) { throw new HttpError(400, error.message) }
    await saveSetting(req, 'badges', badges)
    res.json(await loadSettings(requireDb()))
  }))

  // The contacts on the back of every badge. Refused if the badge fonts cannot print it or it does not fit.
  app.put('/api/admin/settings/badge-back', ...signedIn, requireRole('registration_admin'), asyncHandler(async (req, res) => {
    let back
    try { back = cleanBadgeBack(req.body) } catch (error) { throw new HttpError(400, error.message) }
    const problem = backProblem(back.text)
    if (problem) throw new HttpError(400, problem)
    await saveSetting(req, 'badgeBack', back)
    res.json(await loadSettings(requireDb()))
  }))

  /* Accounts ------------------------------------------------------- */

  app.get('/api/admin/accounts', ...signedIn, requireRole('super_admin'), asyncHandler(async (_req, res) => {
    // The organising team's shared accounts sign in with a username and have no mailbox: that name stands for them here.
    // Whoever registers has the same role here, so the registration says which of them they are: a country's
    // representative, a jury member or a volunteer.
    const result = await query(`SELECT a.id, a.username, COALESCE(a.username, a.email) AS email, a.full_name, a.role, a.email_verified_at, a.last_login_at, a.disabled_at, a.created_at, d.kind, CASE WHEN d.kind = 'country' THEN d.country_territory END AS country
      FROM accounts a LEFT JOIN LATERAL (SELECT kind, country_territory FROM delegations WHERE account_id = a.id ORDER BY created_at LIMIT 1) d ON true ORDER BY a.role, a.email`)
    res.json({ accounts: camelizeRows(result.rows), roles: ROLES, staffRoles: STAFF_ROLES })
  }))

  app.post('/api/admin/accounts', ...signedIn, requireRole('super_admin'), asyncHandler(async (req, res) => {
    const email = requiredString(req.body.email, 'Email').toLowerCase()
    const fullName = requiredString(req.body.fullName, 'Full name')
    const role = requiredString(req.body.role, 'Role')
    if (!isEmail(email)) throw new HttpError(400, 'Enter a valid email address.')
    if (hasNoMailbox(email)) throw new HttpError(400, `${email} has no mailbox, so the code to set their password would never arrive. Use the email address this person reads, such as a Gmail address.`)
    if (!STAFF_ROLES.includes(role)) throw new HttpError(400, 'Choose a staff role. National representatives sign up with an invitation code.')
    const existing = await query('SELECT 1 FROM accounts WHERE lower(email) = $1', [email])
    if (existing.rowCount) throw new HttpError(409, 'An account with this email already exists.')
    // The random password is never shown to anyone; the person sets their own with the emailed code.
    const account = (await query(
      `INSERT INTO accounts (email, full_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, email, full_name, role, created_at`,
      [email, fullName, hashPassword(crypto.randomBytes(32).toString('base64url')), role],
    )).rows[0]
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: 'account_created', entityType: 'account', entityId: account.id, details: { role, account: email } })
    const sent = await issuePasswordCode({ id: account.id, email, fullName }, { setup: true })
    res.status(201).json({ account: camelizeRow(account), ...sent })
  }))

  app.post('/api/admin/accounts/:accountId/setup-code', ...signedIn, requireRole('super_admin'), asyncHandler(async (req, res) => {
    const account = (await query('SELECT id, email, username, full_name, disabled_at FROM accounts WHERE id = $1', [req.params.accountId])).rows[0]
    if (!account) throw new HttpError(404, 'Account not found.')
    if (account.username) throw new HttpError(409, 'This account signs in with a username and has no mailbox, so a code cannot be emailed to it.')
    if (account.disabled_at) throw new HttpError(409, 'Enable the account first.')
    res.status(201).json(await issuePasswordCode({ id: account.id, email: account.email, fullName: account.full_name }, { setup: true }))
  }))

  app.patch('/api/admin/accounts/:accountId', ...signedIn, requireRole('super_admin'), asyncHandler(async (req, res) => {
    if (req.params.accountId === req.user.id) throw new HttpError(400, 'You cannot change your own role or disable your own account.')
    const account = (await query('SELECT id, COALESCE(username, email) AS email, role, disabled_at FROM accounts WHERE id = $1', [req.params.accountId])).rows[0]
    if (!account) throw new HttpError(404, 'Account not found.')
    const role = req.body.role ?? account.role
    if (!ROLES.includes(role)) throw new HttpError(400, 'Unknown role.')
    if (role !== account.role && !STAFF_ROLES.includes(role)) throw new HttpError(400, 'National representative and participant accounts are created through registration, not by changing a role.')
    const disabled = 'disabled' in req.body ? Boolean(req.body.disabled) : Boolean(account.disabled_at)
    const result = await query(
      `UPDATE accounts SET role = $1, disabled_at = CASE WHEN $2 THEN COALESCE(disabled_at, now()) ELSE NULL END, updated_at = now()
       WHERE id = $3 RETURNING id, username, COALESCE(username, email) AS email, role, disabled_at`,
      [role, disabled, account.id],
    )
    // New permissions apply straight away: the person signs in again.
    await query('DELETE FROM sessions WHERE account_id = $1', [account.id])
    const events = []
    if (role !== account.role) events.push(['role_changed', { role, account: account.email }])
    if (disabled !== Boolean(account.disabled_at)) events.push([disabled ? 'account_disabled' : 'account_enabled', { account: account.email }])
    for (const [eventType, details] of events) await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType, entityType: 'account', entityId: account.id, details })
    res.json({ account: camelizeRow(result.rows[0]) })
  }))
}
