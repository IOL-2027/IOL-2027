// End-to-end API checks against a running server. usage: BASE=http://localhost:4000 PW=... node api-test.mjs
import fs from 'node:fs'
import { consentFormKind } from '../consent-pdf.js'
import { buildConsentFormsEmail, buildPickupEmail, buildRegistrationSubmittedEmail } from '../email.js'
const BASE = process.env.BASE ?? 'http://localhost:4000'
const PW = process.env.PW
let pass = 0, fail = 0
const results = []
function check(name, ok, detail = '') { ok ? pass++ : fail++; results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${detail}`}`) }

class Client {
  cookie = ''
  /** The address the request says it comes from, for limits counted by address. */
  from = ''
  async req(method, path, body, { header = true, form } = {}) {
    const headers = {}
    if (header) headers['X-IOL-Request'] = '1'
    if (this.cookie) headers.Cookie = this.cookie
    if (this.from) headers['X-Forwarded-For'] = this.from
    let payload
    if (form) payload = form
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
    const res = await fetch(BASE + path, { method, headers, body: payload, redirect: 'manual' })
    const set = res.headers.get('set-cookie')
    if (set) { const m = set.match(/__session=([^;]*)/); if (m) this.cookie = m[1] ? `__session=${m[1]}` : '' }
    const text = await res.text()
    let json = null; try { json = JSON.parse(text) } catch {}
    return { status: res.status, json, headers: res.headers, text }
  }
  get(p) { return this.req('GET', p) }
  post(p, b, o) { return this.req('POST', p, b ?? {}, o) }
  patch(p, b) { return this.req('PATCH', p, b) }
  put(p, b) { return this.req('PUT', p, b) }
}
async function login(email) {
  const c = new Client()
  const r = await c.post('/api/auth/login', { email, password: PW })
  return { c, r }
}

// --- basics
const anon = new Client()
check('health', (await anon.get('/api/health')).json?.ok === true)
check('me without session is null', (await anon.get('/api/auth/me')).json?.user === null)
check('POST without X-IOL-Request is refused (403)', (await anon.req('POST', '/api/auth/login', { email: 'x', password: 'y' }, { header: false })).status === 403)
check('wrong password -> 401', (await anon.post('/api/auth/login', { email: 'admin', password: 'wrong-password-123' })).status === 401)
check('unknown route -> 404 JSON', (await anon.get('/api/nope')).status === 404)

// --- every role signs in, cookie flags
const roles = {
  'tl.thailand@iol2027.test': 'team_leader', 'tl.japan@iol2027.test': 'team_leader', 'participant.thailand@iol2027.test': 'participant',
  // The organising team's accounts sign in with a username (1 Jan 2027).
  admin: 'registration_admin', finance: 'finance_admin', checkin: 'checkin_staff', welfare: 'welfare_staff',
  content: 'content_editor', viewer: 'viewer', superadmin: 'super_admin', jurycoord: 'jury_coordinator',
}
const S = {}
for (const [email, role] of Object.entries(roles)) {
  const { c, r } = await login(email)
  S[email.split('@')[0]] = c
  check(`login ${email} -> role ${role}`, r.status === 200 && r.json?.user?.role === role, `${r.status} ${JSON.stringify(r.json)}`)
}
const raw = await new Client().post('/api/auth/login', { email: 'admin', password: PW })
const setCookie = raw.headers.get('set-cookie') ?? ''
check('session cookie is HttpOnly + SameSite=Lax + named __session', /__session=/.test(setCookie) && /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie), setCookie)
check('API responses are not cacheable', raw.headers.get('cache-control') === 'no-store')

// The names those accounts had before, and the same at the website's own address, are still the same account.
for (const typed of ['FINANCE', 'finance@iol2027.web.app', 'finance@iol2027-dev.web.app', 'Finance@iol2027.ioling.org']) {
  check(`"${typed}" signs in to the finance account`, (await login(typed)).r.json?.user?.role === 'finance_admin')
}
check('a name nobody has -> 401, which says username', await new Client().post('/api/auth/login', { email: 'nobody', password: PW }).then((r) => r.status === 401 && /username/.test(r.json.error)))
check('an address at our own site that nobody has -> 401, which says email', await new Client().post('/api/auth/login', { email: 'nobody@iol2027.ioling.org', password: PW }).then((r) => r.status === 401 && /email/.test(r.json.error)))
check('a username has no mailbox: asking for a reset code makes none', (await new Client().post('/api/auth/password-reset/request', { email: 'finance' })).json?.developmentCode === undefined)

const tl = S['tl.thailand'], jp = S['tl.japan']
const thaiId = (await tl.get('/api/auth/me')).json.user.delegationId
const japanId = (await jp.get('/api/auth/me')).json.user.delegationId
check('TL me includes delegationId and country', Boolean(thaiId) && (await tl.get('/api/auth/me')).json.user.country === 'Thailand (TEST)')

// --- delegation isolation + field filtering
const own = await tl.get(`/api/registration/delegations/${thaiId}`)
check('TL reads own delegation', own.status === 200)
check('TL sees own passport numbers', own.json.members.some((m) => m.passportNumber))
check('TL cannot read another country (404)', (await tl.get(`/api/registration/delegations/${japanId}`)).status === 404)
check('TL cannot edit another country (404)', (await tl.patch(`/api/registration/delegations/${japanId}`, { numberOfObservers: 3 })).status === 404)
check('Japan TL cannot read Thailand (404)', (await jp.get(`/api/registration/delegations/${thaiId}`)).status === 404)
const japanMember = (await S.admin.get(`/api/registration/delegations/${japanId}`)).json.members.find((m) => m.role === 'contestant')
check('TL cannot edit another country\'s person (404)', (await tl.patch(`/api/registration/members/${japanMember.id}`, { displayName: 'hijack' })).status === 404)
const fin = await S.finance.get(`/api/registration/delegations/${thaiId}`)
check('Finance reads delegation', fin.status === 200)
check('Finance does NOT see passport, DOB, food, medical, emergency', fin.json.members.every((m) => !('passportNumber' in m) && !('dateOfBirth' in m) && !('foodAllergyNotes' in m) && !('medicalAccessibilityNotes' in m) && !('emergencyContact' in m) && !('emergencyContactPhone' in m)))
const wel = await S.welfare.get(`/api/registration/delegations/${thaiId}`)
check('Welfare sees food/medical but NOT passport', wel.json.members.some((m) => 'foodAllergyNotes' in m) && wel.json.members.every((m) => !('passportNumber' in m)))
check('Welfare cannot edit (404)', (await S.welfare.patch(`/api/registration/delegations/${thaiId}`, { numberOfObservers: 1 })).status === 404)
check('Viewer cannot read a delegation (404)', (await S.viewer.get(`/api/registration/delegations/${thaiId}`)).status === 404)
check('Check-in staff cannot read a delegation (404)', (await S.checkin.get(`/api/registration/delegations/${thaiId}`)).status === 404)
check('Participant cannot read the delegation (404)', (await S['participant.thailand'].get(`/api/registration/delegations/${thaiId}`)).status === 404)
check('Participant reads own record', (await S['participant.thailand'].get('/api/participant/me')).json?.member?.displayName === 'Narin Chaiwat')

// --- staff endpoints by role
const can = async (c, path) => (await c.get(path)).status
check('Viewer: dashboard 200', await can(S.viewer, '/api/admin/dashboard') === 200)
check('Viewer: delegations list 403', await can(S.viewer, '/api/admin/delegations') === 403)
check('Viewer: the contest page, with names and accessibility needs, 403', await can(S.viewer, '/api/admin/contest') === 403)
check('Content editor: dashboard 403', await can(S.content, '/api/admin/dashboard') === 403)
check('Check-in: dashboard 403', await can(S.checkin, '/api/admin/dashboard') === 403)
check('Welfare: welfare list 200', await can(S.welfare, '/api/admin/welfare') === 200)
check('Welfare: payments 403', await can(S.welfare, '/api/admin/payments') === 403)
check('TL: dashboard 403', await can(tl, '/api/admin/dashboard') === 403)
check('Admin: email log 200', await can(S.admin, '/api/admin/email-deliveries') === 200)
check('Finance: email log 403', await can(S.finance, '/api/admin/email-deliveries') === 403)
check('Super admin: accounts 200', await can(S.superadmin, '/api/admin/accounts') === 200)
check('Admin: accounts 403', await can(S.admin, '/api/admin/accounts') === 403)

// --- Team Leader journey with payment gate
check('setup: 2 teams, 1 observer', (await tl.patch(`/api/registration/delegations/${thaiId}`, { numberOfTeams: 2, numberOfObservers: 1 })).status === 200)
check('invalid team count rejected', (await tl.patch(`/api/registration/delegations/${thaiId}`, { numberOfTeams: 3 })).status === 400)
check('departure before arrival rejected', (await tl.patch(`/api/registration/delegations/${thaiId}`, { declaredArrivalDate: '2027-07-20', declaredDepartureDate: '2027-07-19' })).status === 400)
check('adding a person before payment -> 409', (await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'contestant', displayName: 'Early Bird' })).status === 409)
check('proof before invoice -> 409', (await tl.post(`/api/registration/delegations/${thaiId}/payment-proof`, undefined, { form: (() => { const f = new FormData(); f.append('proof', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'p.pdf'); return f })() })).status === 409)
const inv = await tl.put(`/api/registration/delegations/${thaiId}/invoice`, { recipientName: 'National Linguistics Olympiad Thailand', invoiceCount: 1 })
const thaiTotal = (await tl.get(`/api/registration/delegations/${thaiId}`)).json.fees.total
check('invoice saved, amount computed by server from the fee table', inv.status === 200 && thaiTotal > 0 && Number(inv.json.payment.amountDue) === thaiTotal, `${thaiTotal} ${JSON.stringify(inv.json.payment)}`)
check('the invoice is numbered like IOL2027/23', /^IOL2027\/\d+$/.test(inv.json.payment?.invoiceNumber ?? ''), JSON.stringify(inv.json.payment))
const invPdf = await tl.get(`/api/registration/delegations/${thaiId}/invoice`)
check('the invoice downloads as a PDF', invPdf.status === 200 && invPdf.headers.get('content-type') === 'application/pdf' && invPdf.text.startsWith('%PDF'), invPdf.status)
// The day of the transfer comes with the proof and sets the fee tier (meeting of 15 Dec 2026); not a day to come.
const future = new FormData(); future.append('transferredOn', '2099-01-01'); future.append('proof', new Blob(['%PDF-1.4 test proof'], { type: 'application/pdf' }), 'transfer.pdf')
check('a transfer date in the future is refused (400)', (await tl.post(`/api/registration/delegations/${thaiId}/payment-proof`, undefined, { form: future })).status === 400)
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
const form = new FormData(); form.append('transferredOn', yesterday); form.append('proof', new Blob(['%PDF-1.4 test proof'], { type: 'application/pdf' }), 'transfer.pdf')
const proof = await tl.post(`/api/registration/delegations/${thaiId}/payment-proof`, undefined, { form })
check('proof upload -> awaiting_review', proof.status === 201 && proof.json.payment.status === 'awaiting_review', JSON.stringify(proof.json))
check('the transfer date is kept, and a transfer before the early bird end keeps that rate', proof.json.payment.transferredOn === yesterday && proof.json.payment.feeTier === 'early_bird', JSON.stringify(proof.json.payment))
const bad = new FormData(); bad.append('proof', new Blob(['x'], { type: 'text/plain' }), 'x.txt')
check('non-PDF/JPG/PNG proof rejected', (await tl.post(`/api/registration/delegations/${thaiId}/payment-proof`, undefined, { form: bad })).status === 400)
const added = await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'contestant', displayName: 'Arun Songsiri', dateOfBirth: '2008-11-18' })
check('person added after proof', added.status === 201)
check('Team and observers locked once the proof is in (409)', (await tl.patch(`/api/registration/delegations/${thaiId}`, { numberOfObservers: 0 })).status === 409)
check('invoice details locked once the proof is in (409)', (await tl.put(`/api/registration/delegations/${thaiId}/invoice`, { recipientName: 'Someone Else', invoiceCount: 1 })).status === 409)
check('other delegation fields still save after the proof', (await tl.patch(`/api/registration/delegations/${thaiId}`, { welfareNote: 'None' })).status === 200)
// Finance returns the proof: People stays open, and a new proof can be uploaded.
const queued = (await S.finance.get('/api/admin/payments?status=awaiting_review')).json.payments.find((p) => p.delegationId === thaiId)
check('Finance sees the transfer date', queued?.transferredOn === yesterday, JSON.stringify(queued))
const returned = await S.finance.post(`/api/admin/payments/${queued.id}/reject`, { note: 'The amount is short.' })
check('Finance returns the proof', returned.status === 200 && returned.json.payment.status === 'rejected', JSON.stringify(returned.json))
check('People stays open after a returned proof', (await tl.patch(`/api/registration/members/${added.json.member.id}`, { badgeName: 'Arun' })).status === 200)
// Several files at once, of different types, added to the proof.
const again = new FormData()
again.append('proof', new Blob(['%PDF-1.4 new proof'], { type: 'application/pdf' }), 'transfer-2.pdf')
again.append('proof', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' }), 'transfer-2-screenshot.png')
const reproof = await tl.post(`/api/registration/delegations/${thaiId}/payment-proof`, undefined, { form: again })
check('files added after a returned proof -> awaiting_review', reproof.status === 201 && reproof.json.payment.status === 'awaiting_review' && reproof.json.attachments.length === 2, JSON.stringify(reproof.json))
const proofFiles = (await tl.get(`/api/registration/delegations/${thaiId}`)).json.attachments.filter((a) => a.kind === 'payment_proof' && a.paymentId === reproof.json.payment.id)
check('the proof is all three files', proofFiles.length === 3, JSON.stringify(proofFiles))
check('a proof file can be removed', (await tl.req('DELETE', `/api/registration/attachments/${proofFiles[0].id}/proof`)).status === 200)
check('and is gone: nobody can open it any more (404)', (await tl.get(`/api/registration/attachments/${proofFiles[0].id}`)).status === 404 && (await S.finance.get(`/api/registration/attachments/${proofFiles[0].id}`)).status === 404)
const left = (await tl.get(`/api/registration/delegations/${thaiId}`)).json.attachments.filter((a) => a.kind === 'payment_proof' && a.paymentId === reproof.json.payment.id)
await tl.req('DELETE', `/api/registration/attachments/${left[0].id}/proof`)
check('the last proof file cannot be removed (409)', (await tl.req('DELETE', `/api/registration/attachments/${left[1].id}/proof`)).status === 409)
// Names in Team and observers still save after the proof (they do not change the fees). Since 21 Dec 2026 only the
// national representative is named there; the other Team Leaders are added in People, after the payment (IOL Board).
const thaiNames = await tl.patch(`/api/registration/delegations/${thaiId}`, { nationalRepresentativeName: 'Dr. Ananya Somchai', representativeTeam: 0 })
let thaiNow = (await tl.get(`/api/registration/delegations/${thaiId}`)).json
const leadersIn = (data) => data.teams.map((t) => data.members.find((m) => m.role === 'team_leader' && m.teamId === t.id))
check('Team and observers names only the representative: Team B has no Team Leader yet', thaiNames.status === 200 && leadersIn(thaiNow)[0]?.displayName === 'Dr. Ananya Somchai' && leadersIn(thaiNow)[0]?.email === 'tl.thailand@iol2027.test' && !leadersIn(thaiNow)[1], JSON.stringify(thaiNow.members.filter((m) => m.role === 'team_leader')))
const noLeader = await tl.post(`/api/registration/delegations/${thaiId}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })
check('submit asks for the missing Team Leader in People', noLeader.json?.missing?.includes(`${thaiNow.teams[1].name}: add its Team Leader in People`), JSON.stringify(noLeader.json))
check('a Team Leader needs a team (400)', (await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'team_leader', displayName: 'No Team' })).status === 400)
check('a team takes one Team Leader (400)', (await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'team_leader', displayName: 'Second Leader', teamId: thaiNow.teams[0].id })).status === 400)
const kitti = await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'team_leader', displayName: 'Kittipong Rattana', teamId: thaiNow.teams[1].id })
check('a Team Leader is added in People, after the payment', kitti.status === 201 && kitti.json.member.role === 'team_leader' && kitti.json.member.teamId === thaiNow.teams[1].id, JSON.stringify(kitti.json))
check('the representative cannot take a team that has its Team Leader (409)', (await tl.patch(`/api/registration/delegations/${thaiId}`, { nationalRepresentativeName: 'Dr. Ananya Somchai', representativeTeam: 1 })).status === 409)
check('the representative’s own Team Leader record cannot be removed in People (400)', (await tl.req('DELETE', `/api/registration/members/${leadersIn(thaiNow)[0].id}`)).status === 400)
check('nor moved to another role there (400)', (await tl.patch(`/api/registration/members/${leadersIn(thaiNow)[0].id}`, { role: 'observer' })).status === 400)
check('a Team Leader added in People can become a contestant and back', (await tl.patch(`/api/registration/members/${kitti.json.member.id}`, { role: 'contestant' })).status === 200
  && (await tl.patch(`/api/registration/members/${kitti.json.member.id}`, { role: 'team_leader', teamId: thaiNow.teams[1].id })).status === 200)
check('the representative may stop leading a team: their record goes, the other stays', (await tl.patch(`/api/registration/delegations/${thaiId}`, { nationalRepresentativeName: 'Dr. Ananya Somchai', representativeTeam: null })).status === 200)
thaiNow = (await tl.get(`/api/registration/delegations/${thaiId}`)).json
check('…leaving Team A without a Team Leader and Team B with Kittipong', !leadersIn(thaiNow)[0] && leadersIn(thaiNow)[1]?.id === kitti.json.member.id, JSON.stringify(thaiNow.members.filter((m) => m.role === 'team_leader')))
// Pages from before 21 Dec 2026 still send every Team Leader's name: kept, without touching the one added in People.
check('names from an older page still save', (await tl.patch(`/api/registration/delegations/${thaiId}`, { nationalRepresentativeName: 'Dr. Ananya Somchai', representativeTeam: 0, teamLeaderNames: ['', 'Kittipong Rattana'] })).status === 200)
thaiNow = (await tl.get(`/api/registration/delegations/${thaiId}`)).json
const thaiLeaders = leadersIn(thaiNow)
check('the representative leads Team A again, with the account email; Team B keeps its Team Leader', thaiLeaders[0]?.displayName === 'Dr. Ananya Somchai' && thaiLeaders[0]?.email === 'tl.thailand@iol2027.test' && thaiLeaders[1]?.id === kitti.json.member.id && thaiNow.members.filter((m) => m.role === 'team_leader').length === 2, JSON.stringify(thaiNow.members.filter((m) => m.role === 'team_leader')))
const blocked = await tl.post(`/api/registration/delegations/${thaiId}/submit`)
check('submit with missing steps -> 409 + list', blocked.status === 409 && Array.isArray(blocked.json.missing) && blocked.json.missing.length > 0, JSON.stringify(blocked.json))
await tl.patch(`/api/registration/delegations/${thaiId}`, { completedSteps: ['start', 'setup', 'teams', 'people', 'welfare', 'travel'], declaredArrivalDate: '2027-07-20', declaredDepartureDate: '2027-07-28' })
const gaps = await tl.post(`/api/registration/delegations/${thaiId}/submit`)
check('submit with incomplete people -> 409 naming them', gaps.status === 409 && gaps.json.missing.some((m) => m.startsWith('Arun Songsiri:')), JSON.stringify(gaps.json))
check('the observer chosen in Team and observers is added, with no email', (await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'observer', displayName: 'Pim Observer', teamId: thaiNow.teams[0].id, observerCategory: 'Parent' })).status === 201)
check('a second observer beyond the one chosen is refused (400)', (await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'observer', displayName: 'Extra Observer' })).status === 400)
// Four contestants for each team (IOL Board, 16 Nov 2026): Thailand B has none yet.
const teamB = thaiNow.teams[1].id
for (const name of ['Ploy Srisuk', 'Tawan Boonmee', 'Fah Chaiyo', 'Krit Wongsa']) await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'contestant', displayName: name, teamId: teamB })
check('a fifth contestant in a team is refused (400)', (await tl.post(`/api/registration/delegations/${thaiId}/members`, { role: 'contestant', displayName: 'Too Many', teamId: teamB })).status === 400)
const intoFull = await tl.patch(`/api/registration/members/${added.json.member.id}`, { teamId: teamB })
check('…and one moved into a full team, saying what to do', intoFull.status === 400 && /already has its four contestants\. Put this contestant in your other team/.test(intoFull.json?.error ?? ''), JSON.stringify(intoFull.json))
check('food must come from the list (400)', (await tl.patch(`/api/registration/members/${thaiLeaders[0].id}`, { diet: ['Pizza only'] })).status === 400)
check('“No special diet” stands alone (400)', (await tl.patch(`/api/registration/members/${thaiLeaders[0].id}`, { diet: ['No special diet', 'Vegan'] })).status === 400)
// Needs, not preferences (testers' feedback, 14 Dec 2026): the options that were dropped are refused, a food allergy is taken.
check('a dropped food option (No pork) is refused (400)', (await tl.patch(`/api/registration/members/${thaiLeaders[0].id}`, { diet: ['No pork'] })).status === 400)
const allergy = await tl.patch(`/api/registration/members/${thaiLeaders[0].id}`, { diet: ['Halal', 'Nut allergy'], foodAllergyNotes: 'Peanuts: severe' })
check('a food allergy with details saves', allergy.status === 200, JSON.stringify(allergy.json))
const snapshot = (await tl.get(`/api/registration/delegations/${thaiId}`)).json
// Everything each person needs (IOL Board, 21 Dec 2026): no emergency contact or observer email; a phone for everyone
// but contestants; contestants under 20 on 23 July 2027 with their contest accessibility answer; adults (20 or over on
// 21 July 2027) as Team Leaders and volunteers.
const details = { badgeName: 'Test', officialName: 'Test Person', passportName: 'TEST PERSON', passportNumber: 'T1234567', passportNationality: 'Thai', dateOfBirth: '1985-04-02', genderForRoomAllocation: 'Male', tshirtSize: 'M', poloSize: 'M', mobileWhatsapp: '+66 81 234 5678', diet: ['No special diet'] }
const contestantDetails = { ...details, dateOfBirth: '2008-01-01', mobileWhatsapp: null, examLanguage: 'English (British)', contestAccessNeeds: false }
const preGaps = (await tl.post(`/api/registration/delegations/${thaiId}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })).json?.missing ?? []
check('submit asks Team Leaders and observers for a phone, contestants for contest accessibility, nobody for an emergency contact or email',
  preGaps.some((m) => m.startsWith('Pim Observer:') && m.includes('phone (WhatsApp)')) && preGaps.some((m) => m.startsWith('Kittipong Rattana:') && m.includes('phone (WhatsApp)'))
  && preGaps.some((m) => m.startsWith('Ploy Srisuk:') && m.includes('contest accessibility requirements') && !m.includes('phone')) && !preGaps.some((m) => /emergency|email/.test(m)), JSON.stringify(preGaps))
for (const m of snapshot.members) await tl.patch(`/api/registration/members/${m.id}`, m.role === 'contestant' ? { ...contestantDetails, teamId: m.teamId ?? snapshot.teams[0].id } : details)
for (const t of snapshot.teams) await tl.patch(`/api/registration/teams/${t.id}`, { contestLanguage: t.contestLanguage ?? 'English (British)' })
// Each team has a name of its own: the same one twice was a bare 500, and an empty one saved nothing (23 Dec 2026).
if (snapshot.teams.length > 1) check('two teams cannot share a name (409)', (await tl.patch(`/api/registration/teams/${snapshot.teams[1].id}`, { name: ` ${snapshot.teams[0].name.toUpperCase()} ` })).status === 409)
check('a team cannot be left without a name (400)', (await tl.patch(`/api/registration/teams/${snapshot.teams[0].id}`, { name: '  ' })).status === 400)
check('a team keeps its own name (200)', (await tl.patch(`/api/registration/teams/${snapshot.teams[0].id}`, { name: snapshot.teams[0].name })).status === 200)
// The age rules, on saving (IOL Board, 21 Dec 2026)
const ploy = snapshot.members.find((m) => m.displayName === 'Ploy Srisuk')
const turns20 = await tl.patch(`/api/registration/members/${ploy.id}`, { dateOfBirth: '2007-07-23' })
check('a contestant who is 20 on the day of the individual contest is refused (400)', turns20.status === 400 && /under 20 on 23 July 2027/.test(turns20.json?.error ?? ''), JSON.stringify(turns20.json))
check('a contestant who is still 19 on 23 July 2027 is accepted', (await tl.patch(`/api/registration/members/${ploy.id}`, { dateOfBirth: '2007-07-24' })).status === 200)
const youngLeader = await tl.patch(`/api/registration/members/${kitti.json.member.id}`, { dateOfBirth: '2007-07-22' })
check('a Team Leader under 20 on 21 July 2027 is refused (400)', youngLeader.status === 400 && /adults under Thai law/.test(youngLeader.json?.error ?? ''), JSON.stringify(youngLeader.json))
check('a Team Leader who turns 20 on 21 July 2027 is accepted', (await tl.patch(`/api/registration/members/${kitti.json.member.id}`, { dateOfBirth: '2007-07-21' })).status === 200)
check('a Team Leader born in 2024 (a slip of the year) is refused (400)', (await tl.patch(`/api/registration/members/${kitti.json.member.id}`, { dateOfBirth: '2024-03-01' })).status === 400)
check('a contestant cannot become the Team Leader of a team that has one (400)', (await tl.patch(`/api/registration/members/${ploy.id}`, { role: 'team_leader', teamId: snapshot.teams[1].id })).status === 400)
const pim = snapshot.members.find((m) => m.displayName === 'Pim Observer')
check('an observer born last year is refused (400)', (await tl.patch(`/api/registration/members/${pim.id}`, { dateOfBirth: '2026-01-01' })).status === 400)
check('a phone that is not a number is refused (400)', (await tl.patch(`/api/registration/members/${pim.id}`, { mobileWhatsapp: 'ask my mum' })).status === 400)
// Passport numbers that can be one, and a nationality from the list (the user, 22 Dec 2026)
const idOf = async (body) => tl.patch(`/api/registration/members/${pim.id}`, body)
for (const [typed, why, said] of [['ask my mum', 'in words', /6 to 9|digits in it/], ['AA12', 'too short', /6 to 9/], ['AA12345678', 'too long', /6 to 9/], ['AB/12345', 'with a sign in it', /only the letters/], ['ABCDEFG', 'without a digit', /digits in it/], ['AA0000000', 'all zeros', /all its digits are 0/], ['1101700230708', 'that is a Thai ID card number', /Thai ID card number/]]) {
  const refused = await idOf({ passportNumber: typed })
  check(`a passport number ${why} is refused (400)`, refused.status === 400 && said.test(refused.json?.error ?? ''), JSON.stringify(refused.json))
}
check('a passport number is saved in capitals, without spaces or dashes', (await idOf({ passportNumber: ' aa 123-4567 ' })).json?.member?.passportNumber === 'AA1234567')
const mars = await idOf({ passportNationality: 'Marsian' })
check('a nationality not in the list is refused (400)', mars.status === 400 && /choose the country from the list/.test(mars.json?.error ?? ''), JSON.stringify(mars.json))
for (const [typed, saved] of [['Thai', 'Thailand'], [' BRITISH ', 'United Kingdom'], ['uk', 'United Kingdom'], ['South Korea', 'Republic of Korea'], ['Turkey', 'Türkiye'], ["Cote d'Ivoire", 'Côte d’Ivoire'], ['Laos', 'Laos']]) {
  check(`nationality “${typed.trim()}” is saved as ${saved}`, (await idOf({ passportNationality: typed })).json?.member?.passportNationality === saved)
}
check('switching to a Thai ID card with the passport number left in is refused (400)', (await idOf({ idDocument: 'thai_id' })).status === 400)
await idOf({ passportNumber: 'T1234567', passportNationality: 'Thailand' })
// One format for every phone number, with its country code (the user, 22 Dec 2026)
const phoneOf = async (typed) => tl.patch(`/api/registration/members/${pim.id}`, { mobileWhatsapp: typed })
for (const [typed, why] of [['081 234 5678', 'without its country code'], ['+66 81 234 567', 'with a digit missing'], ['+66 81 234 56789', 'with a digit too many'], ['+999 12345678', 'of no country']]) {
  const refused = await phoneOf(typed)
  check(`a phone number ${why} is refused (400)`, refused.status === 400 && /not a full phone number/.test(refused.json?.error ?? ''), JSON.stringify(refused.json))
}
check('a phone number is saved in one format, however it is typed', (await phoneOf('+66 (0)81-234-5678')).json?.member?.mobileWhatsapp === '+66812345678' && (await phoneOf('+44 20 7946 0018')).json?.member?.mobileWhatsapp === '+442079460018')
check('a number with the right digits but a new prefix is kept', (await phoneOf('+44 7700 900123')).json?.member?.mobileWhatsapp === '+447700900123')
await phoneOf('+66 81 234 5678')
check('a contest accessibility answer must be yes or no (400)', (await tl.patch(`/api/registration/members/${ploy.id}`, { contestAccessNeeds: 'maybe' })).status === 400)
await tl.patch(`/api/registration/members/${ploy.id}`, { contestAccessNeeds: true })
const needDetails = (await tl.post(`/api/registration/delegations/${thaiId}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })).json?.missing ?? []
check('a contest accessibility "yes" needs its details', needDetails.some((m) => m.startsWith('Ploy Srisuk:') && m.includes('contest accessibility details')), JSON.stringify(needDetails))
check('…which save', (await tl.patch(`/api/registration/members/${ploy.id}`, { contestAccessNotes: 'Large-print papers' })).status === 200)
check('a "no" clears the details', (await tl.patch(`/api/registration/members/${ploy.id}`, { contestAccessNeeds: false, contestAccessNotes: 'left over' })).json?.member?.contestAccessNotes === null)
await tl.patch(`/api/registration/members/${ploy.id}`, { contestAccessNeeds: true, contestAccessNotes: 'Large-print papers' })
const early = await tl.post(`/api/registration/delegations/${thaiId}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })
check('submit lists the consent forms and travel still missing (409)', early.status === 409 && early.json.missing.some((m) => m.startsWith('Consent forms: upload')) && early.json.missing.some((m) => m.startsWith('Consent forms: tick')) && early.json.missing.some((m) => m.startsWith('Travel:')), JSON.stringify(early.json))

// --- consent forms (24 Nov 2026): a filled-in PDF per person, signed files uploaded, a tick for each person
const formPdf = await tl.req('GET', `/api/registration/members/${thaiLeaders[0].id}/consent-form`)
check('each person’s consent form downloads as a PDF', formPdf.status === 200, String(formPdf.status))
const signed = new FormData()
signed.append('files', new Blob(['%PDF-1.4 signed forms'], { type: 'application/pdf' }), 'thailand-signed.pdf')
signed.append('files', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'one-more.jpg')
const upSigned = await tl.post(`/api/registration/delegations/${thaiId}/consent-files`, undefined, { form: signed })
check('signed consent forms upload, several at once', upSigned.status === 201 && upSigned.json.attachments.length === 2, JSON.stringify(upSigned.json))
// One person's signed form, uploaded on their row (testers' feedback, 14 Dec 2026).
const oneForm = new FormData()
oneForm.append('memberId', thaiLeaders[0].id)
oneForm.append('files', new Blob(['%PDF-1.4 one signed form'], { type: 'application/pdf' }), 'leader-signed.pdf')
const upOne = await tl.post(`/api/registration/delegations/${thaiId}/consent-files`, undefined, { form: oneForm })
check('one person’s signed form uploads on their row', upOne.status === 201 && upOne.json.attachments[0]?.memberId === thaiLeaders[0].id, JSON.stringify(upOne.json))
const notOurs = new FormData()
notOurs.append('memberId', '00000000-0000-4000-8000-000000000000')
notOurs.append('files', new Blob(['%PDF-1.4 x'], { type: 'application/pdf' }), 'x.pdf')
check('a signed form for someone outside the delegation is refused (400)', (await tl.post(`/api/registration/delegations/${thaiId}/consent-files`, undefined, { form: notOurs })).status === 400)
await tl.req('DELETE', `/api/registration/attachments/${upOne.json.attachments[0]?.id}/consent`)
// Run against a local API (files on disk in server/uploads), the removed form's file goes too.
const consentFilesOnDisk = () => { try { return fs.readdirSync(`server/uploads/${thaiId}`).filter((f) => f.startsWith('consent-')).length } catch { return null } }
const onDiskBefore = consentFilesOnDisk()
check('a signed form uploaded by mistake can be removed', (await tl.req('DELETE', `/api/registration/attachments/${upSigned.json.attachments[1].id}/consent`)).status === 200)
if (onDiskBefore !== null) check('the removed form leaves storage too', consentFilesOnDisk() === onDiskBefore - 1, `${onDiskBefore} -> ${consentFilesOnDisk()}`)
const thaiPeople = (await tl.get(`/api/registration/delegations/${thaiId}`)).json.members
check('a consent answer must be yes, no or blank (400)', (await tl.req('PUT', `/api/registration/delegations/${thaiId}/consents`, { answers: [{ memberId: thaiPeople[0].id, consents: 'maybe' }] })).status === 400)
const answers = await tl.req('PUT', `/api/registration/delegations/${thaiId}/consents`, { answers: thaiPeople.map((m, i) => ({ memberId: m.id, consents: i !== 1 })) })
check('each person’s consent is ticked', answers.status === 200 && answers.json.members.every((m) => m.photoConsent !== null), JSON.stringify(answers.json))

// --- travel: the two airports, dates around the programme, one arrival per person
const trip = (body) => tl.post(`/api/registration/delegations/${thaiId}/travel`, { direction: 'arrival', ...body })
check('pickup only from BKK or DMK (400)', (await trip({ travelPoint: 'Bangkok railway station', localDate: '2027-07-21' })).status === 400)
// The organisers' transfers run on 21 July (arrivals) and 28 July (departures) only (testers' feedback, 14 Dec 2026).
const offDay = await trip({ travelPoint: 'Suvarnabhumi Airport (BKK)', flightServiceNumber: 'TG 661', localDate: '2027-07-20', localTime: '09:30' })
check('an airport pickup on 20 July is refused (400)', offDay.status === 400 && /21 July 2027 only/.test(offDay.json?.error ?? ''), JSON.stringify(offDay.json))
check('a date far from the Olympiad is refused (400)', (await trip({ travelPoint: 'Suvarnabhumi Airport (BKK)', localDate: '2026-12-03' })).status === 400)
// Your own way, too, stays within the Olympiad, 21 to 28 July 2027 (IOL Board, 21 Dec 2026).
check('arriving your own way before 21 July is refused (400)', (await trip({ transport: 'own', localDate: '2027-07-20', localTime: '10:00' })).status === 400)
check('leaving your own way after 28 July is refused (400)', (await tl.post(`/api/registration/delegations/${thaiId}/travel`, { direction: 'departure', transport: 'own', localDate: '2027-07-29', localTime: '10:00' })).status === 400)
const firstArrival = await trip({ travelPoint: 'Suvarnabhumi Airport (BKK)', flightServiceNumber: 'TG 661', localDate: '2027-07-21', localTime: '09:30', peopleIds: [thaiLeaders[0].id] })
check('an arrival at BKK saves', firstArrival.status === 201 && firstArrival.json.travelRecord.transport === 'organisers', JSON.stringify(firstArrival.json))
check('the same person on a second arrival is refused (400)', (await trip({ transport: 'own', localDate: '2027-07-21', localTime: '18:00', peopleIds: [thaiLeaders[0].id] })).status === 400)
const ownWay = await trip({ transport: 'own', travelPoint: 'Suvarnabhumi Airport (BKK)', localDate: '2027-07-21', localTime: '18:00', peopleIds: [thaiLeaders[1].id] })
check('making their own way to the hotel saves, without an airport', ownWay.status === 201 && ownWay.json.travelRecord.transport === 'own' && ownWay.json.travelRecord.travelPoint === null, JSON.stringify(ownWay.json))
// Everyone on an arrival and a departure, those who make their own way too (24 Nov 2026).
const rest = thaiPeople.filter((m) => m.id !== thaiLeaders[0].id && m.id !== thaiLeaders[1].id).map((m) => m.id)
await trip({ travelPoint: 'Don Mueang Airport (DMK)', flightServiceNumber: 'FD 3011', localDate: '2027-07-21', localTime: '11:00', peopleIds: rest })
const halfway = await tl.post(`/api/registration/delegations/${thaiId}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })
check('submit names the people without a departure (409)', halfway.status === 409 && halfway.json.missing.some((m) => m.startsWith('Travel:') && m.includes('departure')), JSON.stringify(halfway.json))
await tl.post(`/api/registration/delegations/${thaiId}/travel`, { direction: 'departure', transport: 'organisers', travelPoint: 'Suvarnabhumi Airport (BKK)', flightServiceNumber: 'TG 662', localDate: '2027-07-28', localTime: '20:00', peopleIds: thaiPeople.map((m) => m.id) })
const noTicks = await tl.post(`/api/registration/delegations/${thaiId}/submit`)
check('submitting needs the dress code and insurance boxes ticked (400)', noTicks.status === 400, JSON.stringify(noTicks.json))
const submitted = await tl.post(`/api/registration/delegations/${thaiId}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })
check('submit when complete -> 200', submitted.status === 200 && Boolean(submitted.json.delegation?.dressCodeAcknowledgedAt), JSON.stringify(submitted.json))
check('once submitted, the last signed-form file cannot be removed (409)', (await tl.req('DELETE', `/api/registration/attachments/${upSigned.json.attachments[0].id}/consent`)).status === 409)
check('submit twice -> 409', (await tl.post(`/api/registration/delegations/${thaiId}/submit`)).status === 409)

// --- finance review
const queue = await S.finance.get('/api/admin/payments?status=awaiting_review')
const pay = queue.json.payments.find((p) => p.delegationId === thaiId)
check('Finance sees proof in queue', Boolean(pay))
check('TL cannot approve own payment (403)', (await tl.post(`/api/admin/payments/${pay.id}/approve`)).status === 403)
check('Admin (not finance) cannot approve (403)', (await S.admin.post(`/api/admin/payments/${pay.id}/approve`)).status === 403)
const file = await S.finance.get(`/api/registration/attachments/${pay.proofAttachmentId}`)
check('Finance downloads the proof file', file.status === 200 && file.text.startsWith('%PDF'), String(file.status))
const inline = await S.finance.get(`/api/registration/attachments/${pay.proofAttachmentId}?inline=1`)
check('proof preview is served inline with nosniff', /^inline/.test(inline.headers.get('content-disposition') ?? '') && inline.headers.get('x-content-type-options') === 'nosniff')
check('Viewer cannot download the proof (404)', (await S.viewer.get(`/api/registration/attachments/${pay.proofAttachmentId}`)).status === 404)
const approved = await S.finance.post(`/api/admin/payments/${pay.id}/approve`)
check('Finance approves (status bug fixed)', approved.status === 200 && approved.json.payment.status === 'approved', JSON.stringify(approved.json))
check('approval issues a receipt number', /^IOL2027-R-\d{4,}$/.test(approved.json.payment.receiptNumber ?? ''), approved.json.payment.receiptNumber)
check('approved by the signed-in finance user (audit)', approved.json.payment.reviewedByAccountId === (await S.finance.get('/api/auth/me')).json.user.id)
check('approving twice -> 409', (await S.finance.post(`/api/admin/payments/${pay.id}/approve`)).status === 409)

// --- sign-up with an invite code
const signup = new Client()
check('invite verify (unused code)', (await signup.post('/api/registration/invite/verify', { code: 'iol2027-tst-0001' })).status === 200)
const usedCode = await signup.post('/api/registration/invite/verify', { code: 'IOL2027-THA-SEED' })
check('used invite code -> 409, sign in instead', usedCode.status === 409 && usedCode.json.codeUsed === true && usedCode.json.accountHint === 't•••••@iol2027.test')
check('unknown invite code -> 404', (await signup.post('/api/registration/invite/verify', { code: 'IOL2027-ZZZ-0000' })).status === 404)
check('sign-up with an existing email -> 409 (takeover fixed)', (await signup.post('/api/registration/team-leader-account', { inviteCode: 'IOL2027-TST-0001', email: 'tl.thailand@iol2027.test', password: 'attacker-password-1' })).status === 409)
check('existing account still signs in with its own password', (await login('tl.thailand@iol2027.test')).r.status === 200)
check('short password rejected', (await signup.post('/api/registration/team-leader-account', { inviteCode: 'IOL2027-TST-0001', email: 'new.leader@iol2027.test', password: 'short' })).status === 400)
const created = await signup.post('/api/registration/team-leader-account', { inviteCode: 'IOL2027-TST-0001', email: 'new.leader@iol2027.test', password: 'a-long-enough-password' })
check('sign-up creates account + session + dev code', created.status === 201 && created.json.user.emailVerified === false && /^\d{6}$/.test(created.json.developmentCode ?? ''), JSON.stringify(created.json))
const newId = created.json.user.delegationId
check('unverified account cannot open its delegation (403)', (await signup.get(`/api/registration/delegations/${newId}`)).status === 403)
check('wrong code -> 400', (await signup.post('/api/auth/verify-email', { code: '000000' })).status === 400)
check('resend within a minute -> 429', (await signup.post('/api/auth/verify-email/request')).status === 429)
check('right code verifies', (await signup.post('/api/auth/verify-email', { code: created.json.developmentCode })).json?.user?.emailVerified === true)
const fresh = await signup.get(`/api/registration/delegations/${newId}`)
check('verified account opens its delegation with 1 team auto-created', fresh.status === 200 && fresh.json.teams.length === 1, JSON.stringify(fresh.json?.teams))
check('sign-up asks no name: no names and no Team Leader yet', fresh.json.delegation.nationalRepresentativeName === '' && !fresh.json.members.some((m) => m.role === 'team_leader'), JSON.stringify([fresh.json.delegation.nationalRepresentativeName, fresh.json.members]))
// Team and observers names the national representative and says whether they lead the team; another Team Leader is
// added in People, after the payment (IOL Board, 21 Dec 2026).
const namesAt = (body) => signup.patch(`/api/registration/delegations/${newId}`, body)
check('names without the representative -> 400', (await namesAt({ nationalRepresentativeName: '', representativeIsTeamLeader: true })).status === 400)
check('names without saying who leads -> 400', (await namesAt({ nationalRepresentativeName: 'Kanya Srisuk' })).status === 400)
check('a representative who does not lead saves without naming the Team Leader', (await namesAt({ nationalRepresentativeName: 'Kanya Srisuk', representativeTeam: null })).status === 200)
let named = (await signup.get(`/api/registration/delegations/${newId}`)).json
let leaders = named.members.filter((m) => m.role === 'team_leader')
check('no Team Leader is made before People', leaders.length === 0, JSON.stringify(leaders))
check("the account takes the representative's name", named.delegation.nationalRepresentativeName === 'Kanya Srisuk' && named.delegation.representativeIsTeamLeader === false && (await signup.get('/api/auth/me')).json.user.fullName === 'Kanya Srisuk')
check('ticking "also the Team Leader" saves', (await namesAt({ nationalRepresentativeName: 'Kanya Srisuk', representativeTeam: 0 })).status === 200)
named = (await signup.get(`/api/registration/delegations/${newId}`)).json
leaders = named.members.filter((m) => m.role === 'team_leader')
check('the representative becomes the Team Leader, with the account email', leaders.length === 1 && leaders[0].displayName === 'Kanya Srisuk' && leaders[0].email === 'new.leader@iol2027.test' && leaders[0].teamId === named.teams[0].id, JSON.stringify(leaders))
check('a second observer for one team is refused (400), with where to ask', await (async () => { const r = await namesAt({ observerTeams: [0, 0] }); return r.status === 400 && /iol2027\.th@gmail\.com/.test(r.json?.error ?? '') })())
// A request the organisers agree to is handled by them, in the back office (Jakapun, 21 Dec 2026).
const extraObs = await S.admin.patch(`/api/registration/delegations/${newId}`, { numberOfObservers: 2, observerTeams: [0, 0] })
check('an organiser can add a second observer for one team', extraObs.status === 200 && (await signup.get(`/api/registration/delegations/${newId}`)).json.delegation.numberOfObservers === 2, JSON.stringify(extraObs.json))
check('the representative can still save other answers with the extra observer kept', (await namesAt({ nationalRepresentativeName: 'Kanya Srisuk', representativeTeam: 0, observerTeams: [0, 0] })).status === 200)
check('…but cannot add a third (400)', (await namesAt({ observerTeams: [0, 0, 0] })).status === 400)
check('…and may drop back to one', (await namesAt({ observerTeams: [0] })).status === 200)
check('…after which a second is refused again (400)', (await namesAt({ observerTeams: [0, 0] })).status === 400)
await S.admin.patch(`/api/registration/delegations/${newId}`, { numberOfObservers: 0, observerTeams: [] })
check('used invite code cannot create a second account (hijack fixed)', (await new Client().post('/api/registration/team-leader-account', { inviteCode: 'IOL2027-TST-0001', email: 'hijacker@iol2027.test', password: 'another-long-password' })).status === 404)

// --- the reusable test code (test servers only): each sign-up replaces the account made with it before
const loop = { inviteCode: 'IOL2027-TST-LOOP', email: 'loop@iol2027.test', password: 'a-long-enough-password' }
const firstLoop = await new Client().post('/api/registration/team-leader-account', loop)
check('reusable code creates an account', firstLoop.status === 201, JSON.stringify(firstLoop.json))
check('reusable code still verifies after use', (await new Client().post('/api/registration/invite/verify', { code: 'IOL2027-TST-LOOP' })).status === 200)
const secondLoop = await new Client().post('/api/registration/team-leader-account', loop)
check('reusable code works again with the same email', secondLoop.status === 201 && secondLoop.json.user.id !== firstLoop.json.user?.id, JSON.stringify(secondLoop.json))

// --- jury members and volunteers: one shared code each, an account each (IOL Board, 16 Nov 2026)
async function selfSignUp(code, email) {
  const c = new Client()
  const made = await c.post('/api/registration/team-leader-account', { inviteCode: code, email, password: 'a-long-enough-password' })
  await c.post('/api/auth/verify-email', { code: made.json?.developmentCode })
  return { c, made, id: made.json?.user?.delegationId }
}
check('the jury code verifies as a jury code', (await new Client().post('/api/registration/invite/verify', { code: 'IOL2027-JUR-TEST' })).json?.invite?.kind === 'jury')
const juror = await selfSignUp('IOL2027-JUR-TEST', 'juror.one@iol2027.test')
const juror2 = await selfSignUp('IOL2027-JUR-TEST', 'juror.two@iol2027.test')
check('the shared jury code makes an account for each person', juror.made.status === 201 && juror2.made.status === 201 && juror.id !== juror2.id, JSON.stringify([juror.made.json, juror2.made.json]))
check('the jury code is still not used up', (await new Client().post('/api/registration/invite/verify', { code: 'IOL2027-JUR-TEST' })).status === 200)
const jurySetup = await juror.c.patch(`/api/registration/delegations/${juror.id}`, { nationalRepresentativeName: 'Anna Juror', needsAccommodation: true, numberOfObservers: 1, observerTeams: [0], singleRooms: { teamLeaders: [true], observers: [false] }, completedSteps: ['start', 'setup'] })
const jury = (await juror.c.get(`/api/registration/delegations/${juror.id}`)).json
check('a jury member with an observer and a single room pays for those only', jurySetup.status === 200 && jury.fees.total === jury.feeRules.observerFee + jury.feeRules.singleRoomFee && jury.teams.length === 0, JSON.stringify([jurySetup.json, jury.fees]))
check('Name and room makes the jury member’s own record', jury.members.some((m) => m.role === 'jury' && m.displayName === 'Anna Juror' && m.email === 'juror.one@iol2027.test'), JSON.stringify(jury.members))
check('a jury member’s details open without a payment', (await juror.c.post(`/api/registration/delegations/${juror.id}/members`, { role: 'observer', displayName: 'Jury Guest' })).status === 201)
// One name to type (meeting of 22 Dec 2026): the display name is the official name unless another is given
{
  const own = (await juror.c.get(`/api/registration/delegations/${juror.id}`)).json.members.find((m) => m.role === 'jury')
  const guest = (await juror.c.get(`/api/registration/delegations/${juror.id}`)).json.members.find((m) => m.role === 'observer')
  await juror.c.req('DELETE', `/api/registration/members/${guest.id}`)
  const named = await juror.c.post(`/api/registration/delegations/${juror.id}/members`, { role: 'observer', officialName: 'Jury Guest' })
  check('a person added with only an official name takes it as the display name', named.status === 201 && named.json.member.displayName === 'Jury Guest', JSON.stringify(named.json))
  await juror.c.patch(`/api/registration/members/${own.id}`, { officialName: 'Dr. Anna Maria Juror', displayName: 'Dr. Anna Maria Juror', badgeName: 'Dr. Anna Maria Juror' })
  const corrected = (await juror.c.get(`/api/registration/delegations/${juror.id}`)).json.delegation.nationalRepresentativeName
  check('a name corrected in Your details is the registration’s and the account’s name too', corrected === 'Dr. Anna Maria Juror' && (await juror.c.get('/api/auth/me')).json.user.fullName === 'Dr. Anna Maria Juror', corrected)
  check('a name cannot be cleared (400, not a server error)', (await juror.c.patch(`/api/registration/members/${own.id}`, { displayName: '', officialName: '' })).status === 400)
  await juror.c.patch(`/api/registration/delegations/${juror.id}`, { nationalRepresentativeName: 'Anna Juror' })
  const renamedBack = (await juror.c.get(`/api/registration/delegations/${juror.id}`)).json.members.find((m) => m.role === 'jury')
  check('a page from before 1 Jan 2027, which sends the name with the room, still sets it', renamedBack.officialName === 'Anna Juror' && renamedBack.displayName === 'Anna Juror', JSON.stringify([renamedBack.officialName, renamedBack.displayName]))
  await juror.c.patch(`/api/registration/delegations/${juror.id}`, { nationalRepresentativeName: 'Anna J.' })
  await juror.c.patch(`/api/registration/delegations/${juror.id}`, { nationalRepresentativeName: 'Anna Juror' })
  const renamed = (await juror.c.get(`/api/registration/delegations/${juror.id}`)).json.members.find((m) => m.role === 'jury')
  check('…and a new name there still renames them everywhere', renamed.officialName === 'Anna Juror' && renamed.displayName === 'Anna Juror' && renamed.badgeName === 'Anna Juror', JSON.stringify(renamed.officialName))
}
check('a jury member brings at most the observer chosen (400)', (await juror.c.post(`/api/registration/delegations/${juror.id}/members`, { role: 'observer', displayName: 'Second Guest' })).status === 400)
check('a jury member has no contestants (400)', (await juror.c.post(`/api/registration/delegations/${juror.id}/members`, { role: 'contestant', displayName: 'Kid' })).status === 400)
// The professor (30 Nov 2026): a jury member's observer added with no role given is an observer, not a contestant.
const juror3 = await selfSignUp('IOL2027-JUR-TEST', 'juror.three@iol2027.test')
await juror3.c.patch(`/api/registration/delegations/${juror3.id}`, { nationalRepresentativeName: 'Cara Juror', needsAccommodation: true, numberOfObservers: 1, observerTeams: [0], singleRooms: { teamLeaders: [false], observers: [false] }, completedSteps: ['start', 'setup'] })
const noRole = await juror3.c.post(`/api/registration/delegations/${juror3.id}/members`, { displayName: 'Guest Without Role' })
check('a jury member’s person with no role given is saved as their observer', noRole.status === 201 && noRole.json?.member?.role === 'observer', JSON.stringify([noRole.status, noRole.json]))
// Thai nationals may give a Thai ID card instead of a passport (the professor, 30 Nov 2026).
const juryOwn = (await juror3.c.get(`/api/registration/delegations/${juror3.id}`)).json.members.find((m) => m.role === 'jury')
const makeThaiId = (first12) => first12 + ((11 - ([...first12].reduce((s, c, i) => s + Number(c) * (13 - i), 0) % 11)) % 10)
const badCheck = await juror3.c.patch(`/api/registration/members/${juryOwn.id}`, { idDocument: 'thai_id', passportNumber: '1234567890123' })
check('a Thai ID card number with a wrong check digit is refused, saying so (400)', badCheck.status === 400 && /last digit/.test(badCheck.json?.error ?? ''), JSON.stringify(badCheck.json))
const short = await juror3.c.patch(`/api/registration/members/${juryOwn.id}`, { idDocument: 'thai_id', passportNumber: '123456789012' })
check('a Thai ID card number of 12 digits is refused, with the count (400)', short.status === 400 && /has 12/.test(short.json?.error ?? ''), JSON.stringify(short.json))
const goodId = makeThaiId('110170023070')
const withId = await juror3.c.patch(`/api/registration/members/${juryOwn.id}`, { idDocument: 'thai_id', passportName: 'CARA JUROR', passportNumber: `${goodId.slice(0, 1)} ${goodId.slice(1, 5)} ${goodId.slice(5)}`, passportNationality: 'Laos' })
const cara = (await juror3.c.get(`/api/registration/delegations/${juror3.id}`)).json.members.find((m) => m.role === 'jury')
check('a Thai ID card is saved: digits only, nationality Thailand', withId.status === 200 && cara.idDocument === 'thai_id' && cara.passportNumber === goodId && cara.passportNationality === 'Thailand', JSON.stringify([withId.status, withId.json, cara.idDocument, cara.passportNumber, cara.passportNationality]))
check('an unknown identity document is refused (400)', (await juror3.c.patch(`/api/registration/members/${juryOwn.id}`, { idDocument: 'driving_licence' })).status === 400)
// Chinese, Japanese and Korean names can be printed (1 Dec 2026); a script no badge font has is still refused.
const cjkNames = await juror3.c.patch(`/api/registration/members/${noRole.json.member.id}`, { badgeName: '张伟', officialName: '渡辺さくら' })
const koreanName = await juror3.c.patch(`/api/registration/members/${noRole.json.member.id}`, { badgeName: '김민준' })
check('Chinese, Japanese and Korean names are saved', cjkNames.status === 200 && koreanName.status === 200, JSON.stringify([cjkNames.status, cjkNames.json, koreanName.status, koreanName.json]))
const arabicName = await juror3.c.patch(`/api/registration/members/${noRole.json.member.id}`, { badgeName: 'محمد' })
check('a name in a script the badges cannot print is refused (400)', arabicName.status === 400 && /cannot print/.test(arabicName.json?.error ?? ''), JSON.stringify([arabicName.status, arabicName.json]))
// Recheck of 1 Dec 2026: odd input gets a clear 400 (or 404), never a server error, and is not saved.
const guest = noRole.json.member.id
const oddInput = [
  ['a date of birth written 31/12/2000', { dateOfBirth: '31/12/2000' }], ['a date of birth that does not exist (30 Feb)', { dateOfBirth: '2001-02-30' }],
  ['a date of birth in the future', { dateOfBirth: '2031-01-01' }], ['a T-shirt size not on the list', { tshirtSize: 'XXXXXXL' }],
  ['an email without @', { email: 'not-an-email' }], ['a badge name of 500 characters', { badgeName: 'x'.repeat(500) }], ['a badge name given as a list', { badgeName: ['a'] }],
]
for (const [label, body] of oddInput) {
  const r = await juror3.c.patch(`/api/registration/members/${guest}`, body)
  check(`${label} is refused (400)`, r.status === 400, JSON.stringify([r.status, r.json]))
}
check('a malformed record id is not found (404), not a server error', (await juror3.c.patch('/api/registration/members/not-an-id', { badgeName: 'x' })).status === 404)
const fakePdf = new FormData(); fakePdf.append('files', new Blob(['<html>not a pdf</html>'], { type: 'application/pdf' }), 'page.pdf')
const fakeUpload = await juror3.c.req('POST', `/api/registration/delegations/${juror3.id}/consent-files`, undefined, { form: fakePdf })
check('a web page renamed to .pdf is refused as a consent form (400)', fakeUpload.status === 400 && /not a readable/.test(fakeUpload.json?.error ?? ''), JSON.stringify([fakeUpload.status, fakeUpload.json]))
const ownTrip = await juror3.c.post(`/api/registration/delegations/${juror3.id}/travel`, { direction: 'arrival', transport: 'own', localDate: '2027-07-20', localTime: '25:99', peopleIds: [guest] })
check('a trip time of 25:99 is refused (400)', ownTrip.status === 400 && /hours and minutes/.test(ownTrip.json?.error ?? ''), JSON.stringify([ownTrip.status, ownTrip.json]))
// A jury member who saves an invoice for an observer, then drops the observer: the open invoice follows to 0 and nothing
// is owed any more (release check, 29 Nov 2026).
const invoiceTooSoon = await juror2.c.put(`/api/registration/delegations/${juror2.id}/invoice`, { recipientName: 'Ben Juror', invoiceCount: 1 })
check('invoice before Room is saved -> 409', invoiceTooSoon.status === 409 && /Save Room first/.test(invoiceTooSoon.json?.error ?? ''), `${invoiceTooSoon.status} ${JSON.stringify(invoiceTooSoon.json)}`)
await juror2.c.patch(`/api/registration/delegations/${juror2.id}`, { nationalRepresentativeName: 'Ben Juror', needsAccommodation: true, numberOfObservers: 1, observerTeams: [0], singleRooms: { teamLeaders: [false], observers: [false] }, completedSteps: ['start', 'setup'] })
const j2Invoice = await juror2.c.put(`/api/registration/delegations/${juror2.id}/invoice`, { recipientName: 'Ben Juror', invoiceCount: 1 })
check('a jury member with an observer saves an invoice', j2Invoice.status === 200 || j2Invoice.status === 201, JSON.stringify(j2Invoice.json))
// The early bird rate is for teams: a jury member has until the last day of registration, on screen and in Finance's list.
const j2Fees = (await juror2.c.get(`/api/registration/delegations/${juror2.id}`)).json
check('a jury member’s payment is due on the last day of registration, not the early bird day', j2Fees.fees.dueDate === j2Fees.event.registrationEnds && j2Fees.fees.dueDate !== j2Fees.event.earlyBirdEnds, JSON.stringify([j2Fees.fees.dueDate, j2Fees.event.registrationEnds]))
await juror2.c.patch(`/api/registration/delegations/${juror2.id}`, { numberOfObservers: 0, observerTeams: [] })
const j2 = (await juror2.c.get(`/api/registration/delegations/${juror2.id}`)).json
check('dropping the observer brings the open invoice to 0', j2.fees.total === 0 && Number(j2.payments[0]?.amountDue) === 0, JSON.stringify([j2.fees.total, j2.payments]))
const volunteer = await selfSignUp('IOL2027-VOL-TEST', 'volunteer.one@iol2027.test')
check('a volunteer cannot bring an observer (400)', (await volunteer.c.patch(`/api/registration/delegations/${volunteer.id}`, { nationalRepresentativeName: 'Vee Volunteer', numberOfObservers: 1 })).status === 400)
await volunteer.c.patch(`/api/registration/delegations/${volunteer.id}`, { nationalRepresentativeName: 'Vee Volunteer', needsAccommodation: false, numberOfObservers: 0, observerTeams: [], singleRooms: { teamLeaders: [true], observers: [] }, completedSteps: ['start', 'setup'] })
const vol = (await volunteer.c.get(`/api/registration/delegations/${volunteer.id}`)).json
check('a volunteer without a room pays nothing, even if a single room was ticked', vol.fees.total === 0 && vol.delegation.needsAccommodation === false, JSON.stringify(vol.fees))
const vSelf = vol.members.find((m) => m.role === 'volunteer')
const photo = new FormData(); photo.append('photo', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'photo.jpg')
check('a volunteer uploads a photo', (await volunteer.c.post(`/api/registration/members/${vSelf.id}/photo`, undefined, { form: photo })).status === 201)
const badPhoto = new FormData(); badPhoto.append('photo', new Blob(['%PDF'], { type: 'application/pdf' }), 'photo.pdf')
check('a photo must be a JPG or PNG (400)', (await volunteer.c.post(`/api/registration/members/${vSelf.id}/photo`, undefined, { form: badPhoto })).status === 400)
await volunteer.c.patch(`/api/registration/members/${vSelf.id}`, { ...details })
await volunteer.c.patch(`/api/registration/delegations/${volunteer.id}`, { completedSteps: ['start', 'setup', 'people', 'welfare', 'travel'] })
for (const direction of ['arrival', 'departure']) await volunteer.c.post(`/api/registration/delegations/${volunteer.id}/travel`, { direction, transport: 'own', localDate: direction === 'arrival' ? '2027-07-22' : '2027-07-28', localTime: '10:00', peopleIds: [vSelf.id] })
// Volunteers are expected before the teams (IOL Board, 26 Dec 2026): only their arrival may be up to a week earlier.
{
  const trips = (await volunteer.c.get(`/api/registration/delegations/${volunteer.id}`)).json
  const arrival = trips.travelRecords.find((t) => t.direction === 'arrival'), departure = trips.travelRecords.find((t) => t.direction === 'departure')
  const jurorWindow = (await juror3.c.get(`/api/registration/delegations/${juror3.id}`)).json.options.travelWindow
  check('a volunteer’s arrival dates begin on 14 July, a jury member’s on 21 July', trips.options.travelWindow.arrivalFirst === '2027-07-14' && jurorWindow.first === '2027-07-21' && !jurorWindow.arrivalFirst, JSON.stringify([trips.options.travelWindow, jurorWindow]))
  const sooner = await volunteer.c.patch(`/api/registration/travel/${arrival.id}`, { localDate: '2027-07-17' })
  check('a volunteer may arrive before the teams', sooner.status === 200 && sooner.json.travelRecord.localDate === '2027-07-17', JSON.stringify(sooner.json))
  const tooSoon = await volunteer.c.patch(`/api/registration/travel/${arrival.id}`, { localDate: '2027-07-13' })
  check('…but not more than a week before (400)', tooSoon.status === 400 && /14 July 2027 to 28 July 2027/.test(tooSoon.json?.error ?? ''), JSON.stringify(tooSoon.json))
  check('a volunteer’s departure stays within the Olympiad (400)', (await volunteer.c.patch(`/api/registration/travel/${departure.id}`, { localDate: '2027-07-20' })).status === 400)
  const juryEarly = await juror3.c.post(`/api/registration/delegations/${juror3.id}/travel`, { direction: 'arrival', transport: 'own', localDate: '2027-07-17', localTime: '10:00', peopleIds: [guest] })
  check('a jury member cannot give an arrival before 21 July (400)', juryEarly.status === 400 && /dates of the Olympiad/.test(juryEarly.json?.error ?? ''), JSON.stringify([juryEarly.status, juryEarly.json]))
  await volunteer.c.patch(`/api/registration/travel/${arrival.id}`, { localDate: '2027-07-22' })
}
// Jury members are adults too (28 Dec 2026).
{
  const own = (await juror3.c.get(`/api/registration/delegations/${juror3.id}`)).json.members.find((m) => m.role === 'jury')
  const teen = await juror3.c.patch(`/api/registration/members/${own.id}`, { dateOfBirth: '2007-07-22' })
  check('a jury member under 20 on 21 July 2027 is refused (400)', teen.status === 400 && /Jury members must be adults under Thai law/.test(teen.json?.error ?? ''), JSON.stringify(teen.json))
  check('…and one who turns 20 that day is accepted', (await juror3.c.patch(`/api/registration/members/${own.id}`, { dateOfBirth: '2007-07-21' })).status === 200)
}
// Jury members, volunteers and Team Leaders always sign the adults' form, whatever date of birth was typed; their
// observers and the contestants by age (IOL Board, 26 Dec 2026: a jury member was given the minors' form).
{
  const kinds = (dob) => ['jury', 'volunteer', 'team_leader', 'observer', 'contestant'].map((role) => consentFormKind({ role, date_of_birth: dob })).join()
  check('only observers and contestants can be given the minors’ form', kinds('2026-12-10') === 'adult,adult,adult,under20,under20' && kinds('1990-01-01') === 'adult,adult,adult,adult,adult', kinds('2026-12-10'))
  check('no form is ready without a date of birth', consentFormKind({ role: 'jury', date_of_birth: null }) === null)
  const mail = (people) => buildConsentFormsEmail({ fullName: 'Anna', countryTerritory: 'IOL 2027 jury', people, url: 'https://example.org', kind: 'jury' }).html
  check('a jury member’s email about the form does not mention parents', !/guardian/.test(mail([{ name: 'Anna', form: 'adult' }])) && !/guardian/.test(mail([{ name: 'Anna', form: 'adult' }, { name: 'Guest', form: 'adult' }])) && /guardian/.test(mail([{ name: 'Anna', form: 'adult' }, { name: 'Child', form: 'under20' }])))
}
// A Thai file name, and a Mac screenshot's narrow space, are kept as they are (the professor, 30 Nov 2026).
const volForm = new FormData(); volForm.append('files', new Blob(['%PDF-1.4 signed'], { type: 'application/pdf' }), 'แบบฟอร์ม 10.26.39 AM.pdf')
const volUp = await volunteer.c.post(`/api/registration/delegations/${volunteer.id}/consent-files`, undefined, { form: volForm })
const volFiles = (await volunteer.c.get(`/api/registration/delegations/${volunteer.id}`)).json.attachments.filter((a) => a.kind === 'consent_form').map((a) => a.originalFilename)
check('an uploaded file keeps its Thai name and narrow space', volFiles.includes('แบบฟอร์ม 10.26.39 AM.pdf'), JSON.stringify([volUp.status, volUp.json, volFiles]))
await volunteer.c.req('PUT', `/api/registration/delegations/${volunteer.id}/consents`, { answers: [{ memberId: vSelf.id, consents: true }] })
const volSubmit = await volunteer.c.post(`/api/registration/delegations/${volunteer.id}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })
check('a volunteer submits without any payment', volSubmit.status === 200, JSON.stringify(volSubmit.json))
// Recheck of 30 Nov 2026: after submitting, a single room (or a hotel room) can no longer be added, which would owe money.
check('after submitting, a volunteer cannot add a single room (409)', (await volunteer.c.patch(`/api/registration/delegations/${volunteer.id}`, { needsAccommodation: true, singleRooms: { teamLeaders: [true], observers: [] } })).status === 409)
// Recheck of 30 Nov 2026: no one leaves before they arrive (here, the same day, an hour before landing).
const volDeparture = (await volunteer.c.get(`/api/registration/delegations/${volunteer.id}`)).json.travelRecords.find((t) => t.direction === 'departure')
const earlyMove = await volunteer.c.patch(`/api/registration/travel/${volDeparture.id}`, { localDate: '2027-07-21', localTime: '09:00' })
const kept = (await volunteer.c.get(`/api/registration/delegations/${volunteer.id}`)).json.travelRecords.find((t) => t.id === volDeparture.id)
check('a departure before the same person’s arrival is refused (400), and nothing changes', earlyMove.status === 400 && /leave before arriving/.test(earlyMove.json?.error ?? '') && kept.localDate === volDeparture.localDate, JSON.stringify([earlyMove.status, earlyMove.json, kept.localDate]))
check('after submitting, the volunteer’s name can still change', (await volunteer.c.patch(`/api/registration/delegations/${volunteer.id}`, { nationalRepresentativeName: 'Vera Volunteer' })).status === 200)
check('the incomplete list shows the jury member, not the submitted volunteer', await (async () => {
  const list = (await S.admin.get('/api/admin/incomplete')).json?.registrations ?? []
  return list.some((r) => r.id === juror.id && r.kind === 'jury') && !list.some((r) => r.id === volunteer.id)
})())

// --- someone registering themselves, as the portal asks since 1 Jan 2027: their details first (the name once), then the
// room, and in Travel whether they live in Thailand
{
  const read = async (who) => (await who.c.get(`/api/registration/delegations/${who.id}`)).json
  const full = { ...details, dateOfBirth: '1990-04-02', mobileWhatsapp: '+66 81 234 5678' }
  const dana = await selfSignUp('IOL2027-JUR-TEST', 'juror.four@iol2027.test')
  check('a new jury member has no record and no name yet', (await read(dana)).members.length === 0 && !(await read(dana)).delegation.nationalRepresentativeName)
  check('a jury member has no volunteer’s record (400)', (await dana.c.post(`/api/registration/delegations/${dana.id}/members`, { role: 'volunteer', officialName: 'Dana Juror' })).status === 400)
  const twice = await Promise.all([1, 2].map(() => dana.c.post(`/api/registration/delegations/${dana.id}/members`, { ...full, role: 'jury', officialName: 'Dana Juror' })))
  check('saving Your details twice at once makes one record', twice.map((r) => r.status).sort().join() === '201,409' && (await read(dana)).members.length === 1, JSON.stringify(twice.map((r) => [r.status, r.json?.error])))
  check('…and a second one later is refused, kindly', await dana.c.post(`/api/registration/delegations/${dana.id}/members`, { role: 'jury', officialName: 'Dana' }).then((r) => r.status === 409 && /saved already/.test(r.json.error)))
  const first = await read(dana), self = first.members[0]
  check('the name typed there is everywhere, with the address they sign in with', self.email === 'juror.four@iol2027.test' && first.delegation.nationalRepresentativeName === 'Dana Juror' && (await dana.c.get('/api/auth/me')).json.user.fullName === 'Dana Juror', JSON.stringify([self.email, first.delegation.nationalRepresentativeName]))
  check('a country has no record of this kind, even added by staff (400)', await S.admin.post(`/api/registration/delegations/${japanId}/members`, { role: 'jury', officialName: 'X' }).then((r) => r.status === 400 && /registering themselves/.test(r.json?.error ?? '')))
  check('an observer before the box is ticked is refused (400)', await dana.c.post(`/api/registration/delegations/${dana.id}/members`, { role: 'observer', officialName: 'Dana’s Guest' }).then((r) => r.status === 400 && /I am bringing an observer/.test(r.json.error)))
  const room = await dana.c.patch(`/api/registration/delegations/${dana.id}`, { needsAccommodation: true, singleRooms: { teamLeaders: [false], observers: [] }, completedSteps: ['start', 'setup'] })
  check('the room is saved without sending a name', room.status === 200 && room.json.delegation.nationalRepresentativeName === 'Dana Juror' && room.json.delegation.needsAccommodation === true, JSON.stringify(room.json))

  // Travel: living in Thailand, or flights
  const lives = (who, memberId, livesInThailand) => who.c.put(`/api/registration/members/${memberId}/lives-in-thailand`, { livesInThailand })
  const trip = (who, direction, peopleIds) => who.c.post(`/api/registration/delegations/${who.id}/travel`, { direction, transport: 'own', localDate: direction === 'arrival' ? '2027-07-21' : '2027-07-28', localTime: '10:00', peopleIds })
  const missing = async (who) => (await who.c.post(`/api/registration/delegations/${who.id}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })).json?.missing ?? []
  check('before Travel is answered, submitting asks for it', (await missing(dana)).some((m) => m.startsWith('Travel: Dana Juror')))
  check('the answer is a yes or a no (400)', (await lives(dana, self.id, 'yes')).status === 400)
  await trip(dana, 'arrival', [self.id])
  const ticked = await lives(dana, self.id, true)
  check('living in Thailand takes them off the trips entered before, and the empty trip goes', ticked.status === 200 && ticked.json.member.livesInThailand === true && ticked.json.removedTrips === 1 && (await read(dana)).travelRecords.length === 0, JSON.stringify(ticked.json))
  check('…and then nothing more is asked about travel', !(await missing(dana)).some((m) => m.startsWith('Travel')), JSON.stringify(await missing(dana)))
  check('a trip entered after all means they are travelling', (await trip(dana, 'arrival', [self.id])).status === 201 && (await read(dana)).members[0].livesInThailand === false)
  check('a country is not asked (400), nor can another account answer (404)', (await lives({ c: jp }, (await jp.get(`/api/registration/delegations/${japanId}`)).json.members[0].id, true)).status === 400 && (await lives({ c: jp }, self.id, true)).status === 404)
  // With an observer: each of the two answers for themselves, and a trip one of them stays on is kept.
  await dana.c.patch(`/api/registration/delegations/${dana.id}`, { numberOfObservers: 1, observerTeams: [0] })
  const guest = (await dana.c.post(`/api/registration/delegations/${dana.id}/members`, { ...full, role: 'observer', officialName: 'Dana’s Guest' })).json.member
  const shared = (await trip(dana, 'departure', [guest.id, self.id])).json.travelRecord
  check('the people on a trip stand in the order of People, whichever order they were ticked in', (await read(dana)).travelRecords.find((t) => t.id === shared.id).memberIds.join() === [self.id, guest.id].join(), JSON.stringify((await read(dana)).travelRecords))
  const stays = await lives(dana, self.id, true)
  check('their observer stays on a shared trip', stays.json.removedTrips === 1 && (await read(dana)).travelRecords.map((t) => [t.id, t.memberIds.join()].join()).join(';') === [shared.id, guest.id].join(), JSON.stringify((await read(dana)).travelRecords))
  check('…and only the observer’s arrival is still asked for', (await missing(dana)).filter((m) => m.startsWith('Travel')).join() === 'Travel: Dana’s Guest: arrival details', JSON.stringify(await missing(dana)))
  // The consent forms went out with the jury member's details, and go once more with the observer's.
  const forms = (await S.admin.get('/api/admin/email-deliveries')).json.deliveries.filter((m) => m.recipientEmail === 'juror.four@iol2027.test' && m.purpose === 'consent_forms')
  check('the consent forms are emailed again when an observer joins', forms.length === 2, JSON.stringify(forms.map((m) => m.subject)))
  const danaFees = (await read(dana)).fees.lines
  check('the fees speak to one person', danaFees.map((l) => l.label).join() === 'Observer,Single room' && /you share a twin room/.test(danaFees[1].detail), JSON.stringify(danaFees))
  // The observer is not coming after all: their trips and their signed form go with them, the jury member's own stay.
  const signed = (id, who) => { const f = new FormData(); f.append('memberId', id); f.append('files', new Blob(['%PDF-1.4 signed'], { type: 'application/pdf' }), `${who}.pdf`); return { form: f } }
  for (const [id, who] of [[self.id, 'dana'], [guest.id, 'guest']]) await dana.c.post(`/api/registration/delegations/${dana.id}/consent-files`, undefined, signed(id, who))
  await trip(dana, 'arrival', [guest.id])
  const before = await read(dana), guestForm = before.attachments.find((a) => a.originalFilename === 'guest.pdf')
  const removed = await dana.c.req('DELETE', `/api/registration/members/${guest.id}`)
  await dana.c.patch(`/api/registration/delegations/${dana.id}`, { numberOfObservers: 0, observerTeams: [] })
  const after = await read(dana)
  check('an observer who is not coming leaves no trip and no signed form behind', removed.status === 204 && before.attachments.length === 2 && before.travelRecords.length === 2 && after.travelRecords.length === 0 && after.attachments.map((a) => a.originalFilename).join() === 'dana.pdf'
    && (await dana.c.get(`/api/registration/attachments/${guestForm?.id}`)).status === 404 && after.fees.total === 0, JSON.stringify([removed.status, before.travelRecords.length, after.travelRecords, after.attachments]))
  check('…and the jury member’s own record cannot be removed (400)', (await dana.c.req('DELETE', `/api/registration/members/${self.id}`)).status === 400)

  // A volunteer who lives in Thailand: no trip, and nothing more to give.
  const mai = await selfSignUp('IOL2027-VOL-TEST', 'volunteer.two@iol2027.test')
  const maiSelf = (await mai.c.post(`/api/registration/delegations/${mai.id}/members`, { ...full, role: 'volunteer', officialName: 'Mai Volunteer' })).json.member
  await mai.c.patch(`/api/registration/delegations/${mai.id}`, { needsAccommodation: false, singleRooms: { teamLeaders: [false], observers: [] }, completedSteps: ['start', 'setup', 'people', 'welfare'] })
  const waiting = (await S.admin.get('/api/admin/incomplete')).json.registrations.find((r) => r.id === mai.id)
  check('the organisers’ list says a volunteer has not answered Travel', waiting?.missing.some((m) => m.startsWith('Travel: Mai Volunteer')), JSON.stringify(waiting))
  check('the volunteer answers that they live in Thailand', (await lives(mai, maiSelf.id, true)).status === 200 && !(await S.admin.get('/api/admin/incomplete')).json.registrations.find((r) => r.id === mai.id)?.missing.some((m) => m.startsWith('Travel')))
  const form = (name, blob, file) => { const f = new FormData(); f.append(name, blob, file); return f }
  await mai.c.post(`/api/registration/delegations/${mai.id}/consent-files`, undefined, { form: form('files', new Blob(['%PDF-1.4 signed'], { type: 'application/pdf' }), 'form.pdf') })
  await mai.c.post(`/api/registration/members/${maiSelf.id}/photo`, undefined, { form: form('photo', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'p.jpg') })
  await mai.c.put(`/api/registration/delegations/${mai.id}/consents`, { answers: [{ memberId: maiSelf.id, consents: true }] })
  const sent = await mai.c.post(`/api/registration/delegations/${mai.id}/submit`, { acknowledgeDressCode: true, acknowledgeInsurance: true })
  check('a volunteer living in Thailand submits without any trip', sent.status === 200, JSON.stringify(sent.json))
  const maiMail = (await S.admin.get('/api/admin/email-deliveries')).json.deliveries.filter((m) => m.recipientEmail === 'volunteer.two@iol2027.test').map((m) => m.purpose)
  check('…and gets their badge at once', maiMail.includes('registration_submitted') && maiMail.includes('badges_issued'), JSON.stringify(maiMail))
  check('the Volunteers list, Delegations and the exports say so', (await S.admin.get('/api/admin/volunteers')).json.volunteers.find((v) => v.id === mai.id)?.livesInThailand === true
    && (await S.admin.get('/api/admin/delegations')).json.delegations.find((d) => d.id === mai.id)?.travelStatus === 'not_needed'
    && /Lives in Thailand/.test((await S.admin.get('/api/admin/exports/people')).text), JSON.stringify((await S.admin.get('/api/admin/delegations')).json.delegations.find((d) => d.id === mai.id)))
}

// --- the check of everything, 1 Jan 2027: money changed after the proof, pickups, welfare, and whom the log names
{
  const emma = await selfSignUp('IOL2027-JUR-TEST', 'juror.five@iol2027.test')
  const at = `/api/registration/delegations/${emma.id}`
  const read = async () => (await emma.c.get(at)).json
  const self = (await emma.c.post(`${at}/members`, { ...details, dateOfBirth: '1990-04-02', role: 'jury', officialName: 'Emma Juror' })).json.member
  await emma.c.patch(at, { needsAccommodation: true, singleRooms: { teamLeaders: [true], observers: [] }, completedSteps: ['start', 'setup', 'people'] })

  // Paid for a single room that the organisers then take off: the invoice and its proof stay as they were sent, and
  // both the person and Finance can see that the registration now comes to something else.
  const fee = (await read()).fees.total
  await emma.c.put(`${at}/invoice`, { recipientName: 'Emma Juror', invoiceCount: 1 })
  const proofOf = (name) => { const f = new FormData(); f.append('transferredOn', yesterday); f.append('proof', new Blob(['%PDF-1.4 test proof'], { type: 'application/pdf' }), name); return { form: f } }
  const sentProof = await emma.c.post(`${at}/payment-proof`, undefined, proofOf('emma.pdf'))
  const financeRow = async () => (await S.finance.get('/api/admin/payments')).json.payments.find((p) => p.delegationId === emma.id)
  const queuedRow = await financeRow()
  check('Finance sees who is paying, and the amount the registration comes to now', sentProof.status < 300 && fee > 0 && queuedRow?.kind === 'jury' && queuedRow.nationalRepresentativeName === 'Emma Juror' && Number(queuedRow.amountDue) === fee && queuedRow.feesNow === fee, JSON.stringify([sentProof.status, queuedRow]))
  await S.admin.patch(at, { singleRooms: { teamLeaders: [false], observers: [] } })
  const changedRow = await financeRow(), changed = await read()
  check('a room taken off after the proof leaves the invoice, and both sides see the new total', Number(changedRow.amountDue) === fee && changedRow.feesNow === 0 && Number(changed.payments[0].amountDue) === fee && changed.fees.total === 0, JSON.stringify([changedRow.amountDue, changedRow.feesNow, changed.payments[0].amountDue, changed.fees.total]))
  const moneyFile = async (kind) => { const [head, ...rows] = (await S.finance.get(`/api/admin/exports/${kind}`)).text.split('\n'); return { head, row: rows.find((r) => r.includes('Emma Juror')) ?? '' } }
  for (const kind of ['payments', 'invoices']) {
    const file = await moneyFile(kind)
    check(`the ${kind} file says who registered, and what as`, file.head.includes('Registration for,Registered by') && /,jury,Emma Juror,/i.test(file.row) && !/early_bird|normal/.test(file.row), JSON.stringify(file))
  }

  // The organisers' transfer: planned, emailed, shown on the traveller's own Travel page, and out of date once the flight changes.
  const flight = await emma.c.post(`${at}/travel`, { direction: 'arrival', transport: 'organisers', travelPoint: 'Suvarnabhumi Airport (BKK)', flightServiceNumber: 'TG 661', localDate: '2027-07-21', localTime: '09:30', peopleIds: [self.id] })
  const tripId = flight.json?.travelRecord?.id
  const planned = async () => (await S.admin.get('/api/admin/transport')).json.trips.find((t) => t.id === tripId)
  const own = async () => (await read()).travelRecords.find((t) => t.id === tripId)
  const plan = (who, body) => who.patch(`/api/admin/travel/${tripId}`, body)
  const send = async () => (await S.admin.post('/api/admin/transport/send')).json?.sent
  check('a trip with the organisers waits in Transport for its pickup', flight.status === 201 && (await planned())?.people.join() === 'Emma Juror' && (await planned()).planOutdated !== true && (await planned()).locPickupTime === null, JSON.stringify([flight.json, await planned()]))
  check('welfare and the viewer read the transport list, and cannot plan (403)', (await S.welfare.get('/api/admin/transport')).status === 200 && (await S.viewer.get('/api/admin/transport')).status === 200 && (await plan(S.welfare, { pickupTime: '10:30' })).status === 403)
  check('a pickup time that is not a time is refused (400)', (await plan(S.admin, { pickupTime: 'half past ten' })).status === 400)
  check('a pickup is planned', (await plan(S.admin, { pickupTime: '10:30', transportGroup: 'A2', meetingPoint: 'Gate 3' })).status === 200 && (await planned()).planOutdated === false)
  check('…emailed once, and not again while nothing changed', (await send()) >= 1 && (await send()) === 0)
  const shown = await own(), mailed = (await read()).delegation.pickupEmailedAt
  check('…and the traveller finds it on their Travel page', shown.locPickupTime?.slice(0, 5) === '10:30' && shown.locTransportGroup === 'A2' && shown.locMeetingPointNote === 'Gate 3' && shown.planOutdated === false && Boolean(mailed), JSON.stringify([shown, mailed]))
  check('a flight changed afterwards marks the plan as out of date, for both', (await emma.c.patch(`/api/registration/travel/${tripId}`, { flightServiceNumber: 'TG 917', localTime: '14:05' })).status === 200 && (await planned()).planOutdated === true && (await own()).planOutdated === true, JSON.stringify(await own()))
  check('…and the old pickup time is not emailed again', (await send()) === 0)
  check('…until it is planned again for the new flight', (await plan(S.admin, { pickupTime: '15:00', transportGroup: 'B1', meetingPoint: 'Gate 3' })).status === 200 && (await planned()).planOutdated === false && (await send()) === 1)
  const later = buildPickupEmail({ fullName: 'Rita', countryTerritory: 'Norway', trips: [{ direction: 'arrival', date: '21 July', flight: 'TG 917', people: 'Rita' }], url: 'https://example.org' }).html
  check('the pickup email says when a time is still to come', later.includes('Time to follow') && !/Pickup at/.test(later))
  const residents = (await S.admin.get('/api/admin/transport')).json.residents
  check('Transport names the people who live in Thailand, so nobody looks for their flight', residents.some((r) => r.name === 'Mai Volunteer' && r.kind === 'volunteer') && !residents.some((r) => r.name === 'Emma Juror'), JSON.stringify(residents))
  const needs = (await S.welfare.get('/api/admin/welfare')).json.people
  check('Welfare says who needs no hotel room', needs.find((p) => p.displayName === 'Mai Volunteer')?.noRoom === true && needs.find((p) => p.displayName === 'Emma Juror')?.noRoom === false && needs.every((p) => !('needsAccommodation' in p)), JSON.stringify(needs.find((p) => p.displayName === 'Mai Volunteer')))

  // Badges of the organising team, and the log that says whose badge it was.
  const added = await S.admin.post('/api/admin/event-staff', { fullName: 'Gate Guide', badgeName: 'Gate', category: 'guide', assignment: 'Airport' })
  const badge = added.json?.badges?.[0]
  check('a guide gets a badge', added.status === 201 && badge?.name === 'Gate' && badge.canPrint === true, JSON.stringify(added.json))
  check('a role that is not on the badges is refused (400)', (await S.admin.post('/api/admin/event-staff', { fullName: 'X', category: 'pilot' })).status === 400)
  check('only the registration admin makes badges (403)', (await S.checkin.post('/api/admin/event-staff', { fullName: 'X', category: 'guide' })).status === 403)
  const print = await S.admin.get(`/api/admin/badges/print?id=${badge.id}`)
  check('the badge prints as a PDF', print.status === 200 && print.headers.get('content-type') === 'application/pdf' && print.text.startsWith('%PDF'), String(print.status))
  const renewed = await S.admin.post(`/api/admin/badges/${badge.id}/new-qr`)
  check('a new QR replaces the badge', renewed.status === 200 && renewed.json.badge.issuedAt > badge.issuedAt && renewed.json.badge.canPrint === true, JSON.stringify(renewed.json))
  check('…it can be marked as printed', (await S.admin.post('/api/admin/badges/printed', { badges: [{ id: renewed.json.badge.id, fingerprint: renewed.json.badge.fingerprint }] })).json?.marked === 1)
  const moved = await S.admin.patch(`/api/admin/event-staff/${badge.holderId}`, { badgeName: 'Gate Two' })
  check('…and needs printing again once its name changes', moved.status === 200 && moved.json.badge.name === 'Gate Two' && moved.json.badge.printState !== 'printed', JSON.stringify(moved.json))
  check('…and removed (204)', (await S.admin.req('DELETE', `/api/admin/event-staff/${badge.holderId}`)).status === 204)
  const log = async (type) => (await S.admin.get(`/api/admin/audit?eventType=${type}`)).json.events[0]?.details?.name
  check('the activity log names whose badge it was', (await log('badge_new_qr')) === 'Gate' && (await log('event_staff_updated')) === 'Gate Guide' && (await log('event_staff_removed')) === 'Gate Guide', JSON.stringify([await log('badge_new_qr'), await log('event_staff_updated'), await log('event_staff_removed')]))

  // After a closing date the confirmation email no longer promises changes in the portal.
  const confirmation = (more) => buildRegistrationSubmittedEmail({ countryTerritory: 'Norway', fullName: 'Rita', numberOfTeams: 1, numberOfObservers: 0, paymentConfirmed: true, travelComplete: true, travelUrl: 'https://example.org/?step=travel', peopleDeadline: '2027-05-31', travelDeadline: '2027-06-30', ...more }).html
  check('the confirmation email gives both last days while they are ahead', /until 31 May 2027/.test(confirmation({})) && /until 30 June 2027/.test(confirmation({})))
  check('…only the flights once People is closed', !/31 May/.test(confirmation({ peopleClosed: true })) && /until 30 June 2027/.test(confirmation({ peopleClosed: true })) && /write to/.test(confirmation({ peopleClosed: true })))
  check('…and the organisers’ address once both are', !/31 May|30 June/.test(confirmation({ peopleClosed: true, travelClosed: true })) && /iol2027\.th@gmail\.com/.test(confirmation({ peopleClosed: true, travelClosed: true })))
}

// --- super admin changes a role; that user's sessions end
const accounts = (await S.superadmin.get('/api/admin/accounts')).json.accounts
check('Accounts says who is a jury member, a volunteer or a country’s representative', accounts.find((a) => a.email === 'juror.four@iol2027.test')?.kind === 'jury' && accounts.find((a) => a.email === 'volunteer.two@iol2027.test')?.kind === 'volunteer'
  && accounts.find((a) => a.email === 'tl.japan@iol2027.test')?.country === 'Japan (TEST)' && accounts.find((a) => a.email === 'finance')?.kind === null, JSON.stringify(accounts.slice(0, 2)))
const viewerAcc = accounts.find((a) => a.username === 'viewer')
check('super admin changes a role', (await S.superadmin.patch(`/api/admin/accounts/${viewerAcc.id}`, { role: 'checkin_staff' })).status === 200)
check('changed user is signed out', (await S.viewer.get('/api/auth/me')).json.user === null)
const financeAcc = accounts.find((a) => a.username === 'finance')
check('a shared account is listed by its username, and no setup code goes to it (409)', financeAcc?.email === 'finance' && (await S.superadmin.post(`/api/admin/accounts/${financeAcc.id}/setup-code`)).status === 409, JSON.stringify(financeAcc))
check('super admin cannot change own role', (await S.superadmin.patch(`/api/admin/accounts/${accounts.find((a) => a.username === 'superadmin').id}`, { role: 'viewer' })).status === 400)

// --- people status
const people = await S.admin.get('/api/admin/people')
check('admin people list has stages and missing details', people.status === 200 && people.json.people.length > 0 && people.json.people.every((p) => Array.isArray(p.missingDetails)))
// Thailand is submitted with everyone's travel in, so its badges are issued on submit (stage after "paid").
check('approved Thailand people show as paid, or badged', people.json.people.filter((p) => p.delegationId === thaiId).every((p) => ['paid', 'badge_issued'].includes(p.stage)), JSON.stringify(people.json.people.filter((p) => p.delegationId === thaiId).map((p) => p.stage)))
check('check-in staff sees people without their missing details', (await S.checkin.get('/api/admin/people')).json.people.every((p) => !('missingDetails' in p)))
check('Content editor cannot list people (403)', await can(S.content, '/api/admin/people') === 403)
check('dashboard has people stages', ((await S.finance.get('/api/admin/dashboard')).json.stages ?? []).length === 5)

// --- exports
const peopleCsv = await S.admin.get('/api/admin/exports/people')
check('people CSV: header and download name', peopleCsv.status === 200 && peopleCsv.text.includes('Passport or ID card number') && peopleCsv.text.includes('ID document') && /attachment; filename="iol2027-people-/.test(peopleCsv.headers.get('content-disposition') ?? ''))
const csvBytes = new Uint8Array(await (await fetch(BASE + '/api/admin/exports/people', { headers: { Cookie: S.admin.cookie } })).arrayBuffer())
check('CSV starts with a UTF-8 byte-order mark so Excel keeps Thai text', csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf)
check('every staff role can export (Finance: people)', (await S.finance.get('/api/admin/exports/people')).status === 200)
const invoiceRows = (await S.finance.get('/api/admin/exports/invoices')).text.split('\n')
const juryInvoice = invoiceRows.find((row) => row.includes('Ben Juror')) ?? ''
check('Finance’s invoice list gives a jury member the last day of registration and no fee tier', juryInvoice.includes('2027-04-30') && !juryInvoice.includes('2027-03-12') && !juryInvoice.includes('early_bird'), juryInvoice)
check('…and a country at the early bird rate the early bird day', invoiceRows.some((row) => row.includes('early_bird') && row.includes('2027-03-12')), invoiceRows.slice(0, 3).join(' / '))
check('Finance exports payments', (await S.finance.get('/api/admin/exports/payments')).text.includes('Receipt number'))
const narin = (await S.admin.get(`/api/registration/delegations/${thaiId}`)).json.members.find((m) => m.role === 'contestant')
await S.admin.patch(`/api/registration/members/${narin.id}`, { diet: ['Halal', 'Nut allergy'], foodAllergyNotes: '=HYPERLINK("http://example.com")' })
// The food boxes ticked, and people with nothing to pay (31 Dec 2026).
const welfarePage = (await S.welfare.get('/api/admin/welfare')).json.people
// A jury member's request and their own actions carry their name: they all share the label "IOL 2027 jury" (1 Jan 2027).
await juror.c.patch(`/api/registration/delegations/${juror.id}`, { welfareNote: 'A quiet room, please.' })
check('the Welfare page names the jury member who asks', (await S.welfare.get('/api/admin/welfare')).json.requests.some((r) => r.registration === 'Jury · Anna Juror' && r.welfareNote === 'A quiet room, please.'), JSON.stringify((await S.welfare.get('/api/admin/welfare')).json.requests))
check('…and so does the activity log', (await S.admin.get(`/api/admin/audit?delegationId=${juror.id}`)).json.events.every((e) => e.registration === 'Jury · Anna Juror' && e.kind === 'jury'), JSON.stringify((await S.admin.get(`/api/admin/audit?delegationId=${juror.id}`)).json.events[0]))
check('the welfare page has the food each person ticked', welfarePage.find((p) => p.id === narin.id)?.diet?.join() === 'Halal,Nut allergy' && welfarePage.every((p) => p.diet === null || Array.isArray(p.diet)), JSON.stringify(welfarePage.find((p) => p.id === narin.id)))
const owing = (await S.finance.get('/api/admin/delegations')).json.delegations
check('a volunteer owes nothing, a jury member with an observer does', owing.find((d) => d.id === volunteer.id)?.paymentStatus === 'nothing_to_pay' && owing.find((d) => d.id === juror.id)?.paymentStatus !== 'nothing_to_pay'
  && owing.filter((d) => d.kind === 'country').every((d) => d.paymentStatus !== 'nothing_to_pay'), JSON.stringify(owing.filter((d) => d.kind !== 'country').map((d) => [d.kind, d.paymentStatus])))
// Jury members and volunteers share one "country", so their names decide the order, in the list and in the files (1 Jan 2027).
const juryNames = owing.filter((d) => d.kind === 'jury' && d.nationalRepresentativeName).map((d) => d.nationalRepresentativeName)
check('jury members are listed by name', juryNames.length > 2 && juryNames.join() === [...juryNames].sort((a, b) => a.localeCompare(b, 'en')).join(), juryNames.join())
for (const file of ['delegations', 'payments', 'invoices']) {
  const rows = (await S.finance.get(`/api/admin/exports/${file}`)).text.split('\n'), at = juryNames.map((name) => rows.findIndex((row) => row.includes(name))).filter((n) => n > 0)
  check(`…and in the ${file} file too`, at.length > 0 && at.every((n, i) => !i || n > at[i - 1]), JSON.stringify(at))
}
check('the statistics count them apart from the proofs still to come', (await S.admin.get('/api/admin/dashboard')).json.payment.find((p) => p.status === 'nothing_to_pay')?.count === owing.filter((d) => d.paymentStatus === 'nothing_to_pay').length)
// Countries on their own, and travel by who still has to give a date (1 Jan 2027).
const totals = (await S.admin.get('/api/admin/dashboard')).json, listed = (kind) => owing.filter((d) => (d.kind === 'country') === (kind === 'country'))
check('the statistics count the countries without the jury members and volunteers', listed('others').length > 0 && totals.countries.total === listed('country').length
  && totals.countries.submitted === listed('country').filter((d) => d.registrationStatus === 'submitted').length && totals.registration.reduce((n, r) => n + r.count, 0) === owing.length, JSON.stringify([totals.countries, totals.registration]))
const travelOf = (id) => owing.find((d) => d.id === id)?.travelStatus
check('travel is complete once everyone has an arrival and a departure, and not started without a trip', travelOf(thaiId) === 'complete' && owing.some((d) => d.travelStatus === 'fill_later' && !d.submittedAt), JSON.stringify(owing.map((d) => [d.countryTerritory, d.kind, d.travelStatus])))
check('the statistics and the files say the same', totals.travel.every((t) => owing.filter((d) => d.travelStatus === t.status).length === t.count)
  && (await S.admin.get('/api/admin/exports/summary')).text.split('\n').some((row) => row.startsWith('Thailand') && row.includes(',complete,')))
const welfareCsv = await S.welfare.get('/api/admin/exports/welfare')
check('welfare CSV has no passport column', welfareCsv.status === 200 && !welfareCsv.text.includes('Passport'))
check('spreadsheet formulas are neutralised in CSV', welfareCsv.text.includes("'=HYPERLINK"), welfareCsv.text.slice(0, 300))
check('Content editor lists the exports', (await S.content.get('/api/admin/exports')).json.kinds.includes('people'))
check('unknown export -> 404', (await S.admin.get('/api/admin/exports/everything')).status === 404)
const roomingCsv = await S.admin.get('/api/admin/exports/rooming')
check('rooming CSV flags anyone under 20 at the event', roomingCsv.status === 200 && roomingCsv.text.includes('Under 20 at the event') && !roomingCsv.text.includes('Under 18'), roomingCsv.text.split('\n')[0])

// --- Jury coordinator (IOL Board, 21 Dec 2026): countries signed up, their contest languages and accessibility needs
const jc = S.jurycoord
const contest = await jc.get('/api/admin/contest')
const thaiContest = contest.json?.countries?.find((c) => c.id === thaiId)
const ployContest = thaiContest?.teams.flatMap((t) => t.contestants).find((m) => m.displayName === 'Ploy Srisuk')
check('the Jury coordinator sees each country with its teams, languages and contest accessibility', contest.status === 200 && thaiContest?.teams.length === 2
  && thaiContest.teams.every((t) => t.contestLanguage) && ployContest?.examLanguage === 'English (British)' && ployContest?.accessNeeds === true && ployContest?.accessNotes === 'Large-print papers', JSON.stringify(thaiContest))
check('…and each team’s Team Leader with their phone', thaiContest.teams.every((t) => t.teamLeader?.name && t.teamLeader.phone === '+66 81 234 5678'), JSON.stringify(thaiContest.teams.map((t) => t.teamLeader)))
check('…and only countries, not jury or volunteers', contest.json.countries.every((c) => !/jury|volunteer/i.test(c.countryTerritory)))
// The jury and their observers, in a tab of their own (meeting of 22 Dec 2026)
{
  const people = (await juror.c.get(`/api/registration/delegations/${juror.id}`)).json.members
  const self = people.find((m) => m.role === 'jury'), guest = people.find((m) => m.role === 'observer')
  check('a jury member gives their phone, and their observer’s', (await juror.c.patch(`/api/registration/members/${self.id}`, { mobileWhatsapp: '+66 81 234 5678' })).status === 200
    && (await juror.c.patch(`/api/registration/members/${guest.id}`, { mobileWhatsapp: '+44 20 7946 0018' })).status === 200)
  const flown = await juror.c.post(`/api/registration/delegations/${juror.id}/travel`, { direction: 'arrival', transport: 'own', localDate: '2027-07-22', localTime: '14:20', peopleIds: [self.id] })
  check('…and when they arrive', flown.status === 201, JSON.stringify(flown.json))
}
const juryTab = await jc.get('/api/admin/jury')
const anna = juryTab.json?.jury?.find((j) => j.id === juror.id)
check('the Jury coordinator sees each jury member with the observer they bring', juryTab.status === 200 && anna?.name === 'Anna Juror' && anna.observers.map((o) => o.name).join() === 'Jury Guest', JSON.stringify(anna))
check('…with their contact details and travel, and nothing else about them', Object.keys(anna ?? {}).sort().join() === 'arrival,consent,departure,email,hasPhoto,id,livesInThailand,memberId,name,observers,observersChosen,officialName,phone,registrationStatus,submittedAt,website'
  && Object.keys(anna.observers[0]).sort().join() === 'arrival,departure,email,id,livesInThailand,name,officialName,phone' && anna.email === 'juror.one@iol2027.test', JSON.stringify(anna))
check('…the phones and arrival as entered in the portal', anna.phone === '+66 81 234 5678' && anna.observers[0].phone === '+44 20 7946 0018'
  && anna.arrival?.date === '2027-07-22' && anna.arrival?.time === '14:20' && anna.departure === null && anna.observers[0].arrival === null, JSON.stringify([anna.phone, anna.observers[0], anna.arrival]))
check('the contest page carries no email, and a phone for Team Leaders only', !contest.text.includes('@') && !/phone/i.test(JSON.stringify(contest.json, (k, v) => (k === 'teamLeader' ? undefined : v))))
check('…and no country in it', !juryTab.json.jury.some((j) => j.id === thaiId))
check('Finance and a representative cannot open the jury list (403)', await can(S.finance, '/api/admin/jury') === 403 && await can(tl, '/api/admin/jury') === 403)
const juryCsv = await jc.get('/api/admin/exports/jury')
check('the jury file lists the jury and their observers', juryCsv.status === 200 && juryCsv.text.includes('Anna Juror') && juryCsv.text.includes('Jury Guest') && juryCsv.text.includes('juror.one@iol2027.test') && juryCsv.text.includes('81 234 5678') && juryCsv.text.includes('2027-07-22'), juryCsv.text.slice(0, 200))
check('the Jury coordinator cannot list people (403)', await can(jc, '/api/admin/people') === 403)
check('…nor welfare (403)', await can(jc, '/api/admin/welfare') === 403)
check('…nor open a delegation (404)', (await jc.get(`/api/registration/delegations/${thaiId}`)).status === 404)
const jcKinds = (await jc.get('/api/admin/exports')).json?.kinds ?? []
check('the Jury coordinator’s exports are the contest, contestants and jury files only', jcKinds.join() === 'contestants,contest,jury', JSON.stringify(jcKinds))
check('…and the people file is refused (403)', (await jc.get('/api/admin/exports/people')).status === 403)
const jcContestCsv = await jc.get('/api/admin/exports/contest')
check('the contest CSV has one row per team, with the languages', jcContestCsv.status === 200 && jcContestCsv.text.includes('Team contest language') && jcContestCsv.text.includes('Team Leader’s phone (WhatsApp)') && jcContestCsv.text.includes('+66 81 234 5678') && jcContestCsv.text.includes('Thailand'), jcContestCsv.text.slice(0, 300))
const jcContestants = await jc.get('/api/admin/exports/contestants')
check('the contestants CSV has no passport or date of birth', jcContestants.status === 200 && !/Passport|Date of birth/i.test(jcContestants.text) && jcContestants.text.includes('Large-print papers'))
check('other staff cannot see the contest page (403)', await can(S.finance, '/api/admin/contest') === 403)
check('the registration admin can', (await S.admin.get('/api/admin/contest')).status === 200)

// --- activity log
const audit = await S.admin.get(`/api/admin/audit?delegationId=${thaiId}`)
check('activity log shows the approval by Finance', audit.json.events.some((e) => e.eventType === 'payment_approved' && e.actorEmail === 'finance'))
check('activity log records exports', (await S.admin.get('/api/admin/audit?eventType=export_downloaded')).json.events.length >= 3)
check('Finance cannot read the activity log (403)', await can(S.finance, '/api/admin/audit') === 403)

// --- invitation codes: random, without vowels, 0/O or 1/I, and without the country's letters in them (31 Dec 2026)
const randomCode = /^IOL2027-[BCDFGHJKLMNPQRSTVWXZ]{3}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/
check('Finance cannot list invitation codes (403)', await can(S.finance, '/api/admin/invites') === 403)
const made = await S.admin.post('/api/admin/invites', { invites: [
  { countryTerritory: 'Testopia (TEST)', accreditedOrganisation: 'Testopia Olympiad', contactEmail: 'contact@testopia.test' },
  { countryTerritory: 'Mockland (TEST)' },
] })
check('admin creates invitation codes in bulk', made.status === 201 && made.json.invites.length === 2 && made.json.invites.every((i) => randomCode.test(i.code)), JSON.stringify(made.json))
check('a second code for the same country is refused (409)', (await S.admin.post('/api/admin/invites', { countryTerritory: 'testopia (test)' })).status === 409)
check('a bad contact email is refused (400)', (await S.admin.post('/api/admin/invites', { countryTerritory: 'Elsewhere (TEST)', contactEmail: 'not-an-email' })).status === 400)
const [testopia, mockland] = made.json.invites
const sentInvite = await S.admin.post(`/api/admin/invites/${testopia.id}/send`)
// With email off (local) the send is recorded; on the dev server Resend's test mode refuses .test addresses (502).
check('sending an invite records it, or reports the refusal', (sentInvite.status === 200 && sentInvite.json.invite.sendCount === 1 && sentInvite.json.emailSent === false) || sentInvite.status === 502, JSON.stringify(sentInvite.json))
check('sending without a contact email -> 400', (await S.admin.post(`/api/admin/invites/${mockland.id}/send`)).status === 400)
check('a new code verifies for sign-up', (await new Client().post('/api/registration/invite/verify', { code: testopia.code })).status === 200)
check('revoking a code', (await S.admin.patch(`/api/admin/invites/${testopia.id}`, { status: 'revoked' })).json?.invite?.status === 'revoked')
check('a revoked code no longer verifies', (await new Client().post('/api/registration/invite/verify', { code: testopia.code })).status === 404)
const usedInvite = (await S.admin.get('/api/admin/invites')).json.invites.find((i) => i.code === 'IOL2027-THA-SEED')
check('a used code cannot be changed (409)', (await S.admin.patch(`/api/admin/invites/${usedInvite.id}`, { status: 'revoked' })).status === 409)

// Test codes stay in use beside the real ones, and are left out of what goes to the countries.
check('test codes are not in the list to pass on: with no others there is nothing to print (404)', (await S.admin.get('/api/admin/invites/codes.pdf')).status === 404)
const unusedBefore = (await S.admin.get('/api/admin/dashboard')).json
const realCodes = await S.admin.post('/api/admin/invites', { invites: [{ countryTerritory: 'Belgium' }, { countryTerritory: 'Serbia' }, { countryTerritory: 'Poland' }] })
check('real codes get their fee rates by name: Belgium accredited (6 Dec 2026), Serbia not, Poland a previous host', realCodes.json?.invites?.map((i) => `${i.feeCategory}/${i.maxTeams}`).join() === 'accredited/2,non_accredited/1,previous_host/2' && realCodes.json.invites.every((i) => randomCode.test(i.code)), JSON.stringify(realCodes.json))
const unusedAfter = (await S.admin.get('/api/admin/dashboard')).json
check('Home counts the real codes only', unusedBefore.invitesNotSent === 0 && unusedAfter.invitesNotSent === 3 && !unusedBefore.invites.some((i) => i.status === 'active') && unusedAfter.invites.find((i) => i.status === 'active')?.count === 3, JSON.stringify([unusedBefore.invites, unusedAfter.invites, unusedBefore.invitesNotSent, unusedAfter.invitesNotSent]))
for (const kind of ['jury', 'volunteer']) {
  const real = (await S.admin.post('/api/admin/invites', { kind })).json?.invites?.[0]
  check(`a real ${kind} code can be made beside the test one`, randomCode.test(real?.code ?? '') && real.shared === true, JSON.stringify(real))
  check(`a second real ${kind} code is refused (409)`, (await S.admin.post('/api/admin/invites', { kind })).status === 409)
  const verified = await Promise.all([real?.code, kind === 'jury' ? 'IOL2027-JUR-TEST' : 'IOL2027-VOL-TEST'].map(async (code) => (await new Client().post('/api/registration/invite/verify', { code })).json?.invite?.kind))
  check(`the real and the test ${kind} code both work`, verified.join() === `${kind},${kind}`, verified.join())
  await S.admin.patch(`/api/admin/invites/${real.id}`, { status: 'revoked' })
  const next = (await S.admin.post('/api/admin/invites', { kind })).json?.invites?.[0]
  check(`a revoked ${kind} code cannot come back beside a new one (409)`, Boolean(next) && (await S.admin.patch(`/api/admin/invites/${real.id}`, { status: 'active' })).status === 409)
}

// --- organiser settings: fees and guardian consent
const s0 = await S.finance.get('/api/admin/settings')
check('Finance reads the fee settings', s0.status === 200 && s0.json.fees.singleRoomFee === 400 && s0.json.fees.teamFees.early_bird.accredited[0] === 2070, JSON.stringify(s0.json.fees))
check('Admin cannot change fees (403)', (await S.admin.put('/api/admin/settings/fees', s0.json.fees)).status === 403)
check('a negative fee is refused (400)', (await S.finance.put('/api/admin/settings/fees', { ...s0.json.fees, singleRoomFee: -1 })).status === 400)
const s1 = await S.finance.put('/api/admin/settings/fees', { ...s0.json.fees, observerFee: 300 })
check('Finance sets the observer fee', s1.status === 200 && s1.json.fees.observerFee === 300)
const thaiFees = (await S.admin.get(`/api/registration/delegations/${thaiId}`)).json.fees
check('the observer fee reaches delegation invoices', thaiFees.lines.find((l) => l.key === 'observers').amount === 300 && thaiFees.observersPending === false, JSON.stringify(thaiFees))
check('fees restored', (await S.finance.put('/api/admin/settings/fees', s0.json.fees)).json?.fees?.observerFee === s0.json.fees.observerFee)
const bankForm = { ...s0.json.invoice, bank: { beneficiaryName: 'Test Foundation', bankName: 'Test Bank', accountNumber: '000-000000-0', swiftCode: 'TESTTHBK' } }
check('Admin cannot change the bank account (403)', (await S.admin.put('/api/admin/settings/invoice', bankForm)).status === 403)
check('a malformed SWIFT code is refused (400)', (await S.finance.put('/api/admin/settings/invoice', { ...bankForm, bank: { ...bankForm.bank, swiftCode: 'TEST' } })).status === 400)
check('Finance saves the bank account', (await S.finance.put('/api/admin/settings/invoice', bankForm)).json?.invoice?.bank?.swiftCode === 'TESTTHBK')
check('the Payment step shows the bank account', (await tl.get(`/api/registration/delegations/${thaiId}`)).json?.bank?.accountNumber === '000-000000-0')
check('bank account restored', (await S.finance.put('/api/admin/settings/invoice', s0.json.invoice)).status === 200)
check('Finance cannot change the consent policy (403)', (await S.finance.put('/api/admin/settings/guardian-consent', { required: true, ageThreshold: 18, referenceDate: '2027-07-21' })).status === 403)
const policy = await S.admin.put('/api/admin/settings/guardian-consent', { required: true, ageThreshold: 18, referenceDate: '2027-07-21' })
check('Admin switches guardian consent on', policy.status === 200 && policy.json.guardianConsent.required === true)
const yui = (await S.admin.get(`/api/registration/delegations/${japanId}`)).json.members.find((m) => m.role === 'contestant')
await S.admin.patch(`/api/registration/members/${yui.id}`, { dateOfBirth: '2011-05-01' })
const japanNow = (await S.admin.get(`/api/registration/delegations/${japanId}`)).json
// The old per-contestant guardian upload is superseded by the Consent forms step (review of 27 Nov 2026): even with the
// stored policy on, nobody is flagged and submitting never asks for it.
check('the old guardian consent policy flags nobody', japanNow.members.find((m) => m.id === yui.id).needsGuardianConsent === false)
const consentMissing = await S.admin.post(`/api/registration/delegations/${japanId}/submit`)
check('submission never asks for the old guardian consent form', consentMissing.status === 409 && !consentMissing.json.missing.some((m) => m.includes('guardian consent form')), JSON.stringify(consentMissing.json))
check('consent policy switched back off', (await S.admin.put('/api/admin/settings/guardian-consent', { required: false, ageThreshold: 18, referenceDate: '2027-07-21' })).json?.guardianConsent?.required === false)

// --- staff accounts
check('Admin cannot create accounts (403)', (await S.admin.post('/api/admin/accounts', { email: 'x@iol2027.test', fullName: 'X', role: 'viewer' })).status === 403)
check('a Team Leader cannot be created directly (400)', (await S.superadmin.post('/api/admin/accounts', { email: 'tl.direct@iol2027.test', fullName: 'X', role: 'team_leader' })).status === 400)
const noMailbox = await S.superadmin.post('/api/admin/accounts', { email: 'marketing@iol2027.ioling.org', fullName: 'X', role: 'viewer' })
check('a staff account at our own site, where no mailbox exists -> 400, which says why', noMailbox.status === 400 && /has no mailbox/.test(noMailbox.json?.error ?? ''), JSON.stringify(noMailbox.json))
const staff = await S.superadmin.post('/api/admin/accounts', { email: 'new.staff@iol2027.test', fullName: 'New Staff (TEST)', role: 'welfare_staff' })
check('super admin creates a staff account with a setup code', staff.status === 201 && /^\d{6}$/.test(staff.json.developmentCode ?? ''), JSON.stringify(staff.json))
check('the same email twice -> 409', (await S.superadmin.post('/api/admin/accounts', { email: 'NEW.staff@iol2027.test', fullName: 'Dup', role: 'viewer' })).status === 409)
const staffClient = new Client()
const staffSetup = await staffClient.post('/api/auth/password-reset/confirm', { email: 'new.staff@iol2027.test', code: staff.json.developmentCode, password: 'new-staff-password-2027' })
check('new staff set a password with the code and are verified', staffSetup.status === 200 && staffSetup.json.user.emailVerified === true && staffSetup.json.user.role === 'welfare_staff', JSON.stringify(staffSetup.json))
check('new staff can use their role', (await staffClient.get('/api/admin/welfare')).status === 200)
check('a staff account cannot become a Team Leader (400)', (await S.superadmin.patch(`/api/admin/accounts/${staff.json.account.id}`, { role: 'team_leader' })).status === 400)
const disabled = await S.superadmin.patch(`/api/admin/accounts/${staff.json.account.id}`, { disabled: true })
check('disabling an account signs that person out', disabled.status === 200 && Boolean(disabled.json.account.disabledAt) && (await staffClient.get('/api/auth/me')).json.user === null)
const accountLog = (await S.admin.get('/api/admin/audit?eventType=account_disabled')).json.events[0]
check('activity log says which account was disabled', accountLog?.details?.account === staff.json.account.email)
check('a disabled account cannot sign in', (await new Client().post('/api/auth/login', { email: 'new.staff@iol2027.test', password: 'new-staff-password-2027' })).status === 401)

// --- password reset
const resetAsk = await new Client().post('/api/auth/password-reset/request', { email: 'TL.Japan@iol2027.test' })
check('reset request -> 202 with a dev code', resetAsk.status === 202 && /^\d{6}$/.test(resetAsk.json.developmentCode ?? ''), JSON.stringify(resetAsk.json))
const unknownAsk = await new Client().post('/api/auth/password-reset/request', { email: 'nobody@iol2027.test' })
check('unknown email gets the same answer and no code', unknownAsk.status === 202 && unknownAsk.json.developmentCode === undefined)
check('a second request within a minute sends nothing', (await new Client().post('/api/auth/password-reset/request', { email: 'tl.japan@iol2027.test' })).json.developmentCode === undefined)
const resetter = new Client()
check('wrong reset code -> 400', (await resetter.post('/api/auth/password-reset/confirm', { email: 'tl.japan@iol2027.test', code: '000000', password: 'japan-new-password-2027' })).status === 400)
check('short new password -> 400', (await resetter.post('/api/auth/password-reset/confirm', { email: 'tl.japan@iol2027.test', code: resetAsk.json.developmentCode, password: 'short' })).status === 400)
const resetDone = await resetter.post('/api/auth/password-reset/confirm', { email: 'tl.japan@iol2027.test', code: resetAsk.json.developmentCode, password: 'japan-new-password-2027' })
check('right code sets the password and signs in', resetDone.status === 200 && resetDone.json.user.email === 'tl.japan@iol2027.test', JSON.stringify(resetDone.json))
check('existing sessions end after a reset', (await jp.get('/api/auth/me')).json.user === null)
check('the old password stops working', (await new Client().post('/api/auth/login', { email: 'tl.japan@iol2027.test', password: PW })).status === 401)
check('the new password works', (await new Client().post('/api/auth/login', { email: 'tl.japan@iol2027.test', password: 'japan-new-password-2027' })).status === 200)
check('a used code cannot be reused', (await new Client().post('/api/auth/password-reset/confirm', { email: 'tl.japan@iol2027.test', code: resetAsk.json.developmentCode, password: 'another-new-password-1' })).status === 400)
const guessed = await new Client().post('/api/auth/password-reset/request', { email: 'participant.thailand@iol2027.test' })
for (let i = 0; i < 5; i++) await new Client().post('/api/auth/password-reset/confirm', { email: 'participant.thailand@iol2027.test', code: String(100000 + i), password: 'guessing-password-123' })
check('five wrong guesses retire the code', (await new Client().post('/api/auth/password-reset/confirm', { email: 'participant.thailand@iol2027.test', code: guessed.json.developmentCode, password: 'guessing-password-123' })).status === 400)

// --- logout, lockout
// --- "Emails we sent you" and "Since your last visit" (29 Nov 2026)
const mailList = await tl.get(`/api/registration/delegations/${thaiId}/emails`)
check('the registration lists the emails it was sent', mailList.status === 200 && mailList.json.emails.some((e) => e.purpose === 'payment_confirmed'), JSON.stringify(mailList.json?.emails?.map((e) => e.purpose)))
check('Finance’s own alerts are not in the registration’s list', !mailList.json.emails.some((e) => e.purpose === 'finance_proof_alert'))
check('another delegation cannot list them (404)', (await resetter.get(`/api/registration/delegations/${thaiId}/emails`)).status === 404)
check('the seen mark is set by the registration’s own account', (await tl.post(`/api/registration/delegations/${thaiId}/emails/seen`)).status === 204)
check('right after, nothing is news', (await tl.get(`/api/registration/delegations/${thaiId}/emails`)).json.news.length === 0)
check('staff opening the registration do not mark it seen', (await S.admin.post(`/api/registration/delegations/${thaiId}/emails/seen`)).status === 204)

// --- consent forms as one ZIP, and a mistyped address corrected before it is confirmed (review of 27 Nov 2026)
const zip = await tl.get(`/api/registration/delegations/${thaiId}/consent-forms.zip`)
check('consent forms download as one ZIP', zip.status === 200 && /zip/.test(zip.headers.get('content-type') ?? '') && zip.text.startsWith('PK'), `${zip.status} ${zip.headers.get('content-type')}`)
const otherZip = await resetter.get(`/api/registration/delegations/${thaiId}/consent-forms.zip`) // Japan, signed in again after its reset
check('another delegation cannot download them (404)', otherZip.status === 404, String(otherZip.status))
const typo = new Client()
check('sign-up with an address at our own site -> 400', (await typo.post('/api/registration/team-leader-account', { inviteCode: 'IOL2027-TST-LOOP', email: 'someone@iol2027.ioling.org', password: 'a-long-enough-password' })).status === 400)
const typoMade = await typo.post('/api/registration/team-leader-account', { inviteCode: 'IOL2027-TST-LOOP', email: 'typo.leader@iol2027.tset', password: 'a-long-enough-password' })
check('sign-up with a mistyped address', typoMade.status === 201, JSON.stringify(typoMade.json))
check('change to an address at our own site -> 400', (await typo.post('/api/auth/verify-email/change-address', { email: 'superadmin@iol2027.web.app' })).status === 400)
check('change to an address already in use -> 409', (await typo.post('/api/auth/verify-email/change-address', { email: 'tl.thailand@iol2027.test' })).status === 409)
const moved = await typo.post('/api/auth/verify-email/change-address', { email: 'typo.leader@iol2027.test' })
check('the address can be corrected, with a new code', moved.status === 201 && moved.json.email === 'typo.leader@iol2027.test' && /^\d{6}$/.test(moved.json.developmentCode ?? ''), JSON.stringify(moved.json))
check('the old code no longer works', (await typo.post('/api/auth/verify-email', { code: typoMade.json.developmentCode })).status === 400)
const typoMe = (await typo.get('/api/auth/me')).json.user
check('the account uses the new address', typoMe.email === 'typo.leader@iol2027.test', JSON.stringify(typoMe))
await typo.post('/api/auth/verify-email/change-address', { email: 'typo.leader2@iol2027.test' })
const third = await typo.post('/api/auth/verify-email/change-address', { email: 'typo.leader3@iol2027.test' })
check('a fourth change within the hour -> 429', (await typo.post('/api/auth/verify-email/change-address', { email: 'typo.leader4@iol2027.test' })).status === 429)
check('the latest code confirms it', (await typo.post('/api/auth/verify-email', { code: third.json?.developmentCode })).json?.user?.emailVerified === true)
const typoNow = (await typo.get(`/api/registration/delegations/${typoMe.delegationId}`)).json
check('the registration uses the new address too', typoNow?.delegation?.teamLeaderEmail === 'typo.leader3@iol2027.test', JSON.stringify(typoNow?.delegation))
check('a confirmed address cannot be changed here (409)', (await tl.post('/api/auth/verify-email/change-address', { email: 'other@iol2027.test' })).status === 409)

// After the People deadline only the organisers change people's details (1 Dec 2026).
const eventNow = (await S.admin.get('/api/admin/settings')).json.event
await S.admin.put('/api/admin/settings/event', { ...eventNow, peopleDeadline: '2026-11-01' })
const lateMember = (await tl.get(`/api/registration/delegations/${thaiId}`)).json.members.find((m) => m.role === 'contestant')
const lateEdit = await tl.patch(`/api/registration/members/${lateMember.id}`, { badgeName: 'Late' })
check('after the People deadline a representative cannot change a person (409)', lateEdit.status === 409 && /email the organisers/.test(lateEdit.json?.error ?? ''), JSON.stringify([lateEdit.status, lateEdit.json]))
check('after the People deadline a representative cannot add a person (409)', (await tl.post(`/api/registration/delegations/${thaiId}/members`, { displayName: 'Too Late', role: 'observer' })).status === 409)
check('after the People deadline an organiser still can (200)', (await S.admin.patch(`/api/registration/members/${lateMember.id}`, { badgeName: lateMember.badgeName || 'Late' })).status === 200)
check('People deadline restored', (await S.admin.put('/api/admin/settings/event', eventNow)).status === 200)
// Only what was changed is sent, so a page left open cannot undo a colleague's change (23 Dec 2026).
await S.admin.put('/api/admin/settings/event', { peopleDeadline: '2027-05-30' })
const oneNotice = (await S.admin.put('/api/admin/settings/event', { pickup: 'Times to follow' })).json?.event
check('changing one notice keeps a deadline changed meanwhile', oneNotice?.peopleDeadline === '2027-05-30' && oneNotice?.pickup === 'Times to follow' && oneNotice?.dressCode === eventNow.dressCode, JSON.stringify(oneNotice))
await S.admin.put('/api/admin/settings/event', eventNow)
const oneName = await S.finance.put('/api/admin/settings/invoice', { issuerName: 'Test issuer' })
check('changing the issuer keeps the bank account', oneName.status === 200 && JSON.stringify(oneName.json?.invoice?.bank ?? null) === JSON.stringify(s0.json.invoice.bank ?? null), JSON.stringify(oneName.json))
await S.finance.put('/api/admin/settings/invoice', s0.json.invoice)

// A person swapped in after the badges went out gets a badge only once their photo consent is ticked (18 Dec 2026).
const thaiObserver = (await tl.get(`/api/registration/delegations/${thaiId}`)).json.members.find((m) => m.role === 'observer')
check('a person can be removed after submitting', (await tl.req('DELETE', `/api/registration/members/${thaiObserver.id}`)).status === 204)
const swap = await tl.post(`/api/registration/delegations/${thaiId}/members`, { displayName: 'Late Swap', role: 'observer' })
check('and someone else added in their place, before the deadline (201)', swap.status === 201, JSON.stringify([swap.status, swap.json]))
const swapId = swap.json?.member?.id
for (const direction of ['arrival', 'departure']) await tl.post(`/api/registration/delegations/${thaiId}/travel`, { direction, transport: 'own', travelPoint: 'Suvarnabhumi Airport (BKK)', localDate: direction === 'arrival' ? '2027-07-21' : '2027-07-28', localTime: '12:00', peopleIds: [swapId] })
const badgeFor = async () => (await S.admin.get('/api/admin/badges')).json.badges.some((b) => b.holderId === swapId)
check('no badge for them before the consent tick', !(await badgeFor()))
check('their consent tick is saved', (await tl.put(`/api/registration/delegations/${thaiId}/consents`, { answers: [{ memberId: swapId, consents: false }] })).status === 200)
check('their badge is made once it is ticked', await badgeFor())
check('an emergency phone without enough digits is refused (400)', (await tl.patch(`/api/registration/members/${lateMember.id}`, { emergencyContactPhone: 'call mum' })).status === 400)
check('before the deadline the representative can change a person again', (await tl.patch(`/api/registration/members/${lateMember.id}`, { emergencyContact: 'Parent', emergencyContactPhone: '+66 80 000 0001' })).status === 200)

// Website content (3 Dec 2026): content editors keep the homepage slides and the gallery; the public site reads them.
const jpeg = (width, height) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9])
const slideForm = (fields, image) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); if (image) f.append('image', new Blob([image], { type: 'image/jpeg' }), 'slide.jpg'); return f }
const ed = S.content
const pubSlides = await anon.get('/api/site/slides')
check('anyone reads the homepage slides, cached briefly, with no cookie', pubSlides.status === 200 && Array.isArray(pubSlides.json?.slides) && /public/.test(pubSlides.headers.get('cache-control') ?? '') && !pubSlides.headers.get('set-cookie'), JSON.stringify([pubSlides.status, pubSlides.headers.get('cache-control')]))
check('the content editor lists the slides', (await ed.get('/api/content/slides')).status === 200)
check('check-in staff cannot edit the slides (403)', (await S.checkin.get('/api/content/slides')).status === 403)
check('a registration admin cannot edit the slides (403)', (await S.admin.get('/api/content/slides')).status === 403)
check('signed out, no slide editing (401)', (await anon.get('/api/content/slides')).status === 401)
check('a slide needs a heading (400)', (await ed.post('/api/content/slides', undefined, { form: slideForm({ tag: 'News' }) })).status === 400)
check('a slide link cannot be javascript: (400)', (await ed.post('/api/content/slides', undefined, { form: slideForm({ title: 'X', linkUrl: 'javascript:alert(1)' }) })).status === 400)
check('a slide picture that is too small is refused (400)', /too small/.test((await ed.post('/api/content/slides', undefined, { form: slideForm({ title: 'X' }, jpeg(600, 400)) })).json?.error ?? ''))
check('a slide picture larger than 2560 pixels is refused (400)', (await ed.post('/api/content/slides', undefined, { form: slideForm({ title: 'X' }, jpeg(4000, 3000)) })).status === 400)
check('a slide picture that is not a JPG is refused (400)', (await ed.post('/api/content/slides', undefined, { form: (() => { const f = slideForm({ title: 'X' }); f.append('image', new Blob(['<html>'], { type: 'image/jpeg' }), 'x.jpg'); return f })() })).status === 400)
const newSlide = await ed.post('/api/content/slides', undefined, { form: slideForm({ title: 'Test slide', tag: 'News', shownDate: '2027-01-18', body: 'Body', linkUrl: '/registration', linkLabel: 'How to register' }, jpeg(2000, 1200)) })
check('the content editor adds a slide with a picture (201)', newSlide.status === 201 && Boolean(newSlide.json?.slide?.imageUrl) && newSlide.json.slide.shownDate === '2027-01-18', JSON.stringify(newSlide.json))
const slideId = newSlide.json?.slide?.id
const media = await anon.req('GET', newSlide.json?.slide?.imageUrl ?? '/api/site/media/slide/x', undefined, { header: false })
check('anyone loads the slide picture, cached for good', media.status === 200 && media.headers.get('content-type') === 'image/jpeg' && /immutable/.test(media.headers.get('cache-control') ?? ''), JSON.stringify([media.status, media.headers.get('content-type')]))
check('the new slide shows on the website, last', (await anon.get('/api/site/slides')).json.slides.at(-1)?.id === slideId)
const allIds = (await ed.get('/api/content/slides')).json.slides.map((x) => x.id)
const reordered = await ed.put('/api/content/slides/order', { ids: [...allIds].reverse() })
check('the slides can be put in a new order', reordered.status === 200 && reordered.json.slides[0].id === slideId)
check('an order that leaves a slide out is refused (409)', (await ed.put('/api/content/slides/order', { ids: allIds.slice(1) })).status === 409)
await ed.put('/api/content/slides/order', { ids: allIds })
const hidden = await ed.req('PATCH', `/api/content/slides/${slideId}`, undefined, { form: slideForm({ published: 'false', removeImage: 'true' }) })
check('a slide can be hidden and its picture taken off', hidden.status === 200 && hidden.json.slide.published === false && hidden.json.slide.imageUrl === null && hidden.json.slide.title === 'Test slide', JSON.stringify(hidden.json))
check('a hidden slide is not on the website', !(await anon.get('/api/site/slides')).json.slides.some((x) => x.id === slideId))
check('the content editor removes the slide (204)', (await ed.req('DELETE', `/api/content/slides/${slideId}`)).status === 204)
check('a removed slide is gone (404)', (await ed.req('PATCH', `/api/content/slides/${slideId}`, undefined, { form: slideForm({ title: 'Y' }) })).status === 404)
check('a malformed slide id is a 404', (await ed.req('DELETE', '/api/content/slides/not-an-id')).status === 404)

const photoForm = (fields, full = jpeg(2400, 1600), small = jpeg(900, 600)) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); if (full) f.append('photo', new Blob([full], { type: 'image/jpeg' }), 'p.jpg'); if (small) f.append('thumb', new Blob([small], { type: 'image/jpeg' }), 't.jpg'); return f }
const addPhoto = (fields, ...files) => ed.post('/api/content/gallery/photos', undefined, { form: photoForm(fields, ...files) })
check('a gallery photo needs the day it was taken (400)', (await addPhoto({ caption: 'No date' })).status === 400)
check('a gallery photo cannot be dated in the future (400)', (await addPhoto({ caption: 'Future', takenOn: '2099-01-01' })).status === 400)
check('a gallery photo needs a caption (400)', (await addPhoto({ takenOn: '2026-11-30' })).status === 400)
check('only the three tags are allowed (400)', (await addPhoto({ caption: 'T', takenOn: '2026-11-30', tags: 'activities,party' })).status === 400)
check('a gallery photo without its small copy is refused (400)', (await addPhoto({ caption: 'T', takenOn: '2026-11-30' }, jpeg(2400, 1600), null)).status === 400)
check('only the Gallery page albums are allowed (400)', /^Albums:/.test((await addPhoto({ caption: 'T', takenOn: '2026-11-30', albums: 'day-03,day-09' })).json?.error ?? ''))
const galleryPhoto = await addPhoto({ caption: 'Selection camp', takenOn: '2026-11-30', tags: 'activities,students', credit: 'POSN', albums: 'kasetsart,day-02,day-02' })
check('the content editor uploads a photo (201)', galleryPhoto.status === 201 && galleryPhoto.json?.item?.width === 2400 && galleryPhoto.json.item.tags.join() === 'activities,students', JSON.stringify(galleryPhoto.json))
check('a photo can be in several albums, kept in page order', galleryPhoto.json?.item?.albums?.join() === 'day-02,kasetsart', JSON.stringify(galleryPhoto.json?.item?.albums))
check('a video needs a YouTube address (400)', (await ed.post('/api/content/gallery/videos', { url: 'https://vimeo.com/123', caption: 'V', takenOn: '2026-11-30' })).status === 400)
const galleryVideo = await ed.post('/api/content/gallery/videos', { url: 'https://youtu.be/dQw4w9WgXcQ?t=3', caption: 'Opening video', takenOn: '2026-12-01', tags: ['competition'] })
check('the content editor adds a YouTube video (201)', galleryVideo.status === 201 && galleryVideo.json?.item?.videoId === 'dQw4w9WgXcQ' && galleryVideo.json.item.albums.length === 0, JSON.stringify(galleryVideo.json))
const publicGallery = await anon.get('/api/site/gallery')
check('anyone reads the gallery, newest first', publicGallery.status === 200 && publicGallery.json.items[0]?.id === galleryVideo.json?.item?.id && publicGallery.json.items.some((i) => i.id === galleryPhoto.json?.item?.id))
check('the gallery lists the albums the website shows', publicGallery.json?.albums?.join() === 'day-01,day-02,day-03,day-04,day-05,day-06,day-07,day-08,hotel,kasetsart,chulalongkorn', JSON.stringify(publicGallery.json?.albums))
const filed = await ed.patch(`/api/content/gallery/${galleryVideo.json.item.id}`, { albums: ['chulalongkorn', 'day-07'] })
check('a video can be put in albums afterwards', filed.status === 200 && filed.json.item.albums.join() === 'day-07,chulalongkorn' && filed.json.item.caption === 'Opening video', JSON.stringify(filed.json))
check('an unknown album is refused when changing (400)', (await ed.patch(`/api/content/gallery/${galleryVideo.json.item.id}`, { albums: ['party'] })).status === 400)
check('anyone loads the photo and its small copy', (await anon.req('GET', galleryPhoto.json.item.imageUrl, undefined, { header: false })).status === 200 && (await anon.req('GET', galleryPhoto.json.item.thumbUrl, undefined, { header: false })).status === 200)
const retag = await ed.patch(`/api/content/gallery/${galleryPhoto.json.item.id}`, { tags: ['competition'], caption: 'Selection camp, day 2', published: false })
check('a gallery item can be retagged, recaptioned and hidden', retag.status === 200 && retag.json.item.tags.join() === 'competition' && retag.json.item.published === false && retag.json.item.albums.join() === 'day-02,kasetsart')
check('a hidden item is not on the website', !(await anon.get('/api/site/gallery')).json.items.some((i) => i.id === galleryPhoto.json.item.id))
check('check-in staff cannot change the gallery (403)', (await S.checkin.patch(`/api/content/gallery/${galleryPhoto.json.item.id}`, { published: true })).status === 403)
for (const item of [galleryPhoto, galleryVideo]) check(`the content editor removes a ${item.json.item.kind} (204)`, (await ed.req('DELETE', `/api/content/gallery/${item.json.item.id}`)).status === 204)
check('a removed photo can no longer be loaded (404)', (await anon.req('GET', galleryPhoto.json.item.imageUrl, undefined, { header: false })).status === 404)
check('results staff is no longer a role (400)', (await S.superadmin.post('/api/admin/accounts', { email: 'scorer@iol2027.test', fullName: 'Scorer', role: 'results_staff' })).status === 400)

// --- the website's Jury and Volunteers pages (1 Jan 2027): people added from their registration, photo and all
{
  const pageOf = (name) => `/api/content/people/${name}`
  const PAGE = pageOf('jury')
  const shown = async (name = 'jury') => (await anon.get(`/api/site/people/${name}`)).json
  const personForm = (fields, photo) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); if (photo) f.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'p.jpg'); return f }
  const addPerson = (who, fields, photo, name = 'jury') => who.post(pageOf(name), undefined, { form: personForm(fields, photo) })
  const change = (who, id, fields, photo) => who.req('PATCH', `${PAGE}/${id}`, undefined, { form: personForm(fields, photo) })
  const own = async (who, role) => (await who.c.get(`/api/registration/delegations/${who.id}`)).json.members.find((m) => m.role === role)
  const consent = async (who, memberId, consents) => (await who.c.req('PUT', `/api/registration/delegations/${who.id}/consents`, { answers: [{ memberId, consents }] })).status
  const upload = async (who, memberId, picture) => (await who.c.post(`/api/registration/members/${memberId}/photo`, undefined, { form: personForm({}, picture) })).status
  const bytes = async (who, path) => { const res = await fetch(BASE + path, { headers: who.cookie ? { Cookie: who.cookie } : {} }); return { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) } }
  const same = (got, picture) => got.status === 200 && got.body.equals(Buffer.from(picture))

  const nobody = await anon.get('/api/site/people/jury')
  check('the Jury page starts with nobody and its built-in text, cached briefly, with no cookie', nobody.status === 200 && nobody.json.people.length === 0 && nobody.json.text === null && /public/.test(nobody.headers.get('cache-control') ?? '') && !nobody.headers.get('set-cookie'), nobody.text)
  check('there is no public page of other people (404)', (await anon.get('/api/site/people/staff')).status === 404 && (await anon.get('/api/site/people/constructor')).status === 404 && (await S.superadmin.get(pageOf('staff'))).status === 404)
  const viewer = (await login('viewer')).c // the one from the start was signed out above
  const opens = async (name, ...who) => (await Promise.all(who.map((key) => can(key === 'anon' ? anon : key === 'viewer' ? viewer : S[key], pageOf(name))))).join()
  check('the content editor, registration, the Jury coordinator and a super admin keep the Jury page', await opens('jury', 'content', 'admin', 'jurycoord', 'superadmin') === '200,200,200,200')
  check('…and nobody else', await opens('jury', 'finance', 'checkin', 'welfare', 'viewer', 'tl.thailand', 'anon') === '403,403,403,403,403,401', await opens('jury', 'finance', 'checkin', 'welfare', 'viewer', 'tl.thailand', 'anon'))
  check('the Volunteers page is not the Jury coordinator’s (403)', await opens('volunteers', 'content', 'admin', 'superadmin', 'jurycoord', 'finance') === '200,200,200,403,403')

  const annaSelf = await own(juror, 'jury'), benSelf = await own(juror2, 'jury'), caraSelf = await own(juror3, 'jury')
  const unanswered = await addPerson(jc, { memberId: benSelf.id, name: 'Ben Juror' })
  check('someone who has not answered the consent form cannot go on the website (409)', unanswered.status === 409 && /not answered the consent form/.test(unanswered.json?.error ?? ''), unanswered.text)
  await consent(juror2, benSelf.id, false)
  const declined = await addPerson(jc, { memberId: benSelf.id, name: 'Ben Juror' })
  check('…nor someone who did not consent (409)', declined.status === 409 && /did not consent/.test(declined.json?.error ?? ''), declined.text)
  await consent(juror, annaSelf.id, true)
  const noPhotoYet = await addPerson(jc, { memberId: annaSelf.id, name: 'Anna Juror' })
  check('…nor, with the button, someone without a photo (409)', noPhotoYet.status === 409 && /not uploaded a photo/.test(noPhotoYet.json?.error ?? ''), noPhotoYet.text)
  const first = jpeg(800, 1000), second = jpeg(960, 1200), third = jpeg(880, 1100)
  check('three jury members upload a photo', [await upload(juror, annaSelf.id, first), await upload(juror2, benSelf.id, second), await upload(juror3, caraSelf.id, third)].join() === '201,201,201')
  const before = (await jc.get(PAGE)).json
  check('the editor offers the one who consented and has a photo, and counts the others', before.ready.map((p) => p.name).join() === 'Anna Juror' && before.waiting.total === 4 && before.waiting.declined === 1 && before.waiting.noAnswer === 3 && before.people.length === 0, JSON.stringify(before))
  const listed = (await jc.get('/api/admin/jury')).json
  const inList = (who) => listed.jury.find((j) => j.id === who.id)
  check('the Jury list says who has a photo and what they answered', inList(juror).hasPhoto && inList(juror).consent === true && inList(juror).memberId === annaSelf.id && inList(juror).website === null && inList(juror2).consent === false && inList(juror3).consent === null && listed.photos.join() === '3', JSON.stringify([inList(juror), listed.photos]))

  const seen = await bytes(jc, `${PAGE}/registered/${annaSelf.id}/photo`)
  check('staff see a jury member’s uploaded photo', same(seen, first) && !seen.headers.get('content-disposition') && /private/.test(seen.headers.get('cache-control') ?? ''), seen.status)
  const kept = await bytes(jc, `${PAGE}/registered/${caraSelf.id}/photo?download=1`)
  check('…and can download it, named after them', same(kept, third) && /attachment/.test(kept.headers.get('content-disposition') ?? '') && kept.headers.get('content-disposition').includes('Cara%20Juror.jpg'), kept.headers.get('content-disposition'))
  check('the content editor sees only the photos of people who consented', same(await bytes(ed, `${PAGE}/registered/${annaSelf.id}/photo`), first) && (await bytes(ed, `${PAGE}/registered/${caraSelf.id}/photo`)).status === 404 && (await bytes(ed, `${PAGE}/registered/${benSelf.id}/photo`)).status === 404)
  check('a volunteer’s photo is not reached through the Jury page (404)', (await bytes(jc, `${PAGE}/registered/${vSelf.id}/photo`)).status === 404)
  check('nobody else reaches the photos', (await bytes(anon, `${PAGE}/registered/${annaSelf.id}/photo`)).status === 401 && (await bytes(tl, `${PAGE}/registered/${annaSelf.id}/photo`)).status === 403)

  const zip = await bytes(jc, `${PAGE}/photos.zip`)
  const zipNames = zip.body.toString('latin1')
  check('all the photos download as one ZIP, each named after the person', zip.status === 200 && zip.headers.get('content-type') === 'application/zip' && zip.headers.get('content-disposition').includes('IOL2027-jury-photos.zip') && zipNames.startsWith('PK') && zipNames.includes('IOL 2027 jury photos/Anna Juror.jpg'), zip.headers.get('content-disposition'))
  check('…with those who may not be published in folders that say so', zipNames.includes('Did not consent - do not publish/Ben Juror.jpg') && zipNames.includes('Consent form not answered yet/Cara Juror.jpg'))
  const edZip = (await bytes(ed, `${PAGE}/photos.zip`)).body.toString('latin1')
  check('…and the content editor’s ZIP holds only those who consented', edZip.includes('Anna Juror.jpg') && !edZip.includes('Ben Juror') && !edZip.includes('Cara Juror'))
  check('a part that is not there is a 404', (await bytes(jc, `${PAGE}/photos.zip?part=2`)).status === 404)

  check('a person needs a name (400)', (await addPerson(jc, { memberId: annaSelf.id, name: ' ' })).status === 400)
  const added = await addPerson(jc, { memberId: annaSelf.id, name: 'Anna Juror', role: 'Jury member', country: 'Laos' })
  const annaId = added.json?.person?.id
  check('the Jury coordinator adds a jury member, and their photo comes along (201)', added.status === 201 && added.json.person.shown && added.json.person.photoUrl && added.json.person.newerPhoto === false && same(await bytes(jc, added.json.person.photoUrl), first), added.text)
  check('the same person cannot be added twice (409)', (await addPerson(ed, { memberId: annaSelf.id, name: 'Anna' })).status === 409)
  const onPage = (await shown()).people
  check('the website shows their name, role, country and photo, and nothing else about them', onPage.length === 1 && Object.keys(onPage[0]).sort().join() === 'about,country,id,name,photoUrl,role' && onPage[0].name === 'Anna Juror' && onPage[0].role === 'Jury member' && onPage[0].country === 'Laos', JSON.stringify(onPage))
  const publicPhoto = await bytes(new Client(), onPage[0].photoUrl)
  check('anyone loads the photo, kept for an hour at most, with no cookie', same(publicPhoto, first) && publicPhoto.headers.get('content-type') === 'image/jpeg' && /max-age=3600/.test(publicPhoto.headers.get('cache-control') ?? '') && !publicPhoto.headers.get('set-cookie'), publicPhoto.headers.get('cache-control'))
  check('the Jury list links to them on the website', (await jc.get('/api/admin/jury')).json.jury.find((j) => j.id === juror.id).website?.id === annaId)

  check('a photo that is too small is refused (400)', /too small/.test((await addPerson(jc, { name: 'Small' }, jpeg(200, 250))).json?.error ?? ''))
  const byHand = await addPerson(ed, { name: 'Dora Typed', role: 'Problem Committee', about: 'Line one.\nLine two.', place: '1' }, jpeg(800, 1000))
  const doraId = byHand.json?.person?.id
  check('the content editor types someone in by hand, in first place (201)', byHand.status === 201 && byHand.json.person.memberId === null && (await shown()).people.map((p) => p.name).join() === 'Dora Typed,Anna Juror', byHand.text)
  check('someone without a photo can be typed in too', (await (async () => { const r = await addPerson(jc, { name: 'Eli Plain' }); const gone = await jc.req('DELETE', `${PAGE}/${r.json.person.id}`); return r.status === 201 && r.json.person.photoUrl === null && gone.status === 204 })()))
  const order = await jc.put(`${PAGE}/order`, { ids: [annaId, doraId] })
  check('the people can be put in a new order', order.status === 200 && (await shown()).people.map((p) => p.id).join() === [annaId, doraId].join())
  check('an order that leaves someone out is refused (409)', (await jc.put(`${PAGE}/order`, { ids: [annaId] })).status === 409)
  const edited = await change(jc, doraId, { name: 'Dora Typed', role: '', published: 'false' })
  check('a person can be changed and hidden; what is not sent stays', edited.status === 200 && edited.json.person.role === null && edited.json.person.about === 'Line one.\nLine two.' && edited.json.person.published === false && edited.json.person.photoUrl, edited.text)
  check('a hidden person is not on the website, nor their photo', !(await shown()).people.some((p) => p.id === doraId) && (await bytes(new Client(), `/api/site/people/jury/${doraId}/photo`)).status === 404)
  check('…but the editor still shows both', same(await bytes(ed, edited.json.person.photoUrl), jpeg(800, 1000)))

  check('a newer photo in the portal is offered, not taken by itself', await upload(juror, annaSelf.id, second) === 201 && (await jc.get(PAGE)).json.people.find((p) => p.id === annaId).newerPhoto === true && same(await bytes(new Client(), `/api/site/people/jury/${annaId}/photo`), first))
  const newer = await change(jc, annaId, { photo: 'registration' })
  check('…and comes over with one press', newer.status === 200 && newer.json.person.newerPhoto === false && newer.json.person.photoUrl !== added.json.person.photoUrl && newer.json.person.country === 'Laos' && same(await bytes(new Client(), `/api/site/people/jury/${annaId}/photo`), second), newer.text)
  const ownChoice = await change(jc, annaId, {}, third)
  check('staff can use a photo of their own instead', ownChoice.status === 200 && same(await bytes(new Client(), `/api/site/people/jury/${annaId}/photo`), third))

  check('taking back the consent takes them off the website at once', await consent(juror, annaSelf.id, false) === 200 && (await shown()).people.length === 0 && (await bytes(new Client(), `/api/site/people/jury/${annaId}/photo`)).status === 404)
  const blocked = (await jc.get(PAGE)).json.people.find((p) => p.id === annaId)
  check('…and the editor says why', blocked.published === true && blocked.shown === false && blocked.blockedBy === 'no_consent', JSON.stringify(blocked))
  check('…and the Jury list says they are not shown', (await jc.get('/api/admin/jury')).json.jury.find((j) => j.id === juror.id).website?.shown === false)
  await consent(juror, annaSelf.id, true)
  check('with the consent back, they are back', (await shown()).people.map((p) => p.name).join() === 'Anna Juror')

  const words = { intro: 'Meet the people who mark the papers.', sections: [{ heading: 'What the jury does', body: 'They mark.\n\n- one\n- two', linkUrl: '/contact', linkLabel: 'Contact us' }, { heading: 'Two', body: 'Text' }] }
  check('the page’s text can be changed', (await jc.put(`${PAGE}/text`, words)).status === 200)
  const textNow = (await shown()).text
  check('…and the website shows it', textNow?.intro === words.intro && textNow.sections.length === 2 && textNow.sections[0].linkLabel === 'Contact us' && textNow.sections[1].linkUrl === null, JSON.stringify(textNow))
  const badText = async (body) => (await jc.put(`${PAGE}/text`, body)).status
  check('text without an introduction, a section without a heading, a javascript: link and a ninth section are refused (400)', [await badText({ ...words, intro: '' }), await badText({ ...words, sections: [{ body: 'x' }] }), await badText({ ...words, sections: [{ heading: 'x', body: 'x', linkUrl: 'javascript:alert(1)' }] }), await badText({ ...words, sections: Array.from({ length: 9 }, () => ({ heading: 'x', body: 'x' })) }), await badText({ intro: 'x' })].join() === '400,400,400,400,400')
  check('the original text comes back (204)', (await jc.req('DELETE', `${PAGE}/text`)).status === 204 && (await shown()).text === null)

  const volunteerList = await S.admin.get('/api/admin/volunteers')
  const vera = volunteerList.json?.volunteers?.find((v) => v.id === volunteer.id)
  check('registration sees the volunteers who signed up, each with photo, consent and website', volunteerList.status === 200 && vera?.hasPhoto === true && vera.consent === true && vera.website === null && vera.email === 'volunteer.one@iol2027.test', JSON.stringify(vera))
  check('the volunteers’ list is registration’s only (403)', [await can(jc, '/api/admin/volunteers'), await can(ed, '/api/admin/volunteers'), await can(S.finance, '/api/admin/volunteers')].join() === '403,403,403')
  const onVolunteers = await addPerson(S.admin, { memberId: vSelf.id, name: vera.name }, null, 'volunteers')
  check('a volunteer goes on the Volunteers page, not the Jury page', onVolunteers.status === 201 && (await shown('volunteers')).people.map((p) => p.name).join() === vera.name && !(await shown()).people.some((p) => p.name === vera.name), onVolunteers.text)
  check('…and a jury member cannot be added there (404)', (await addPerson(S.admin, { memberId: caraSelf.id, name: 'Cara' }, null, 'volunteers')).status === 404)
  check('someone on one page is not changed through the other (404)', (await S.admin.req('DELETE', `${PAGE}/${onVolunteers.json.person.id}`)).status === 404)

  check('people are removed from the pages (204)', [(await jc.req('DELETE', `${PAGE}/${doraId}`)).status, (await jc.req('DELETE', `${PAGE}/${annaId}`)).status, (await S.admin.req('DELETE', `${pageOf('volunteers')}/${onVolunteers.json.person.id}`)).status].join() === '204,204,204')
  check('someone removed is gone (404), and can be added again later', (await jc.req('DELETE', `${PAGE}/${annaId}`)).status === 404 && (await jc.get(PAGE)).json.ready.map((p) => p.name).join() === 'Anna Juror')
  const logged = (await S.admin.get('/api/admin/audit')).text
  check('the activity log has each step', ['site_person_added', 'site_person_changed', 'site_person_removed', 'site_people_reordered', 'site_page_text_changed', 'site_page_text_reset', 'photos_downloaded'].every((e) => logged.includes(e)), logged.slice(0, 300))
}

// --- the website's fee table is the portal's (24 Dec 2026)
{
  const { feeTable } = await import('../../src/siteData.ts')
  const { teamFees, observerFee, singleRoomFee } = s0.json.fees
  const byCategory = ['previous_host', 'accredited', 'non_accredited']
  const same = feeTable.periods.every((period, p) => period.rows.every((row, team) => row.prices.every((price, i) => price === (teamFees[['early_bird', 'normal'][p]][byCategory[i]][team] ?? null))))
  check('the fee table on the website has the portal’s amounts', same && feeTable.extras[0].price === observerFee && feeTable.extras[1].price === singleRoomFee, JSON.stringify(teamFees))
}

// --- volunteer applications from the website, and the codes as a PDF (24 Dec 2026)
{
  const pdf = new Blob(['%PDF-1.4\n%test\n'], { type: 'application/pdf' })
  const send = (answers = {}, cv = pdf, name = 'my cv.pdf') => {
    const form = new FormData()
    const all = { fullName: 'Mali Test', email: 'mali@iol2027.test', country: 'Thailand', phone: '081 234 5678', age: '24', organisation: 'Chulalongkorn University', languages: 'Thai (first language), English (fluent)', about: 'Helped at the 2026 camp.\nHappy to do anything.', consent: 'yes', ...answers }
    for (const [key, value] of Object.entries(all)) for (const one of [value ?? []].flat()) form.append(key, one)
    if (cv) form.append('cv', cv, name)
    return new Client().post('/api/volunteers/applications', undefined, { form })
  }
  const list = async () => (await S.admin.get('/api/admin/volunteer-applications')).json
  const before = (await list()).applications.length
  const empty = await send({ fullName: ' ', email: 'nope', country: '', phone: '12', age: '', languages: '', consent: null }, null)
  check('an empty volunteer form names every problem (400)', empty.status === 400 && ['fullName', 'email', 'country', 'phone', 'age', 'languages', 'cv', 'consent'].every((key) => empty.json.fields?.[key]), JSON.stringify(empty.json))
  check('a volunteer of 19 is refused (400)', /20 or over/.test((await send({ age: '19' })).json?.fields?.age ?? ''))
  check('a CV that is not a PDF is refused (400)', (await send({}, new Blob(['hello'], { type: 'text/plain' }), 'cv.txt')).status === 400)
  check('a page renamed to .pdf is refused (400)', Boolean((await send({}, new Blob(['<html>'], { type: 'application/pdf' }))).json?.fields?.cv))
  check('a CV over 10 MB is refused (400)', (await send({}, new Blob(['%PDF', new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'application/pdf' }))).status === 400)
  check('a form filled in by a program is thrown away', (await send({ website: 'https://spam.example' })).status === 201 && (await list()).applications.length === before)
  check('a volunteer applies (201)', (await send()).status === 201)
  const first = (await list()).applications.find((a) => a.email === 'mali@iol2027.test')
  check('the application is listed, its phone read as a number of the country', first?.phone === '+66 81 234 5678' && first.ageOnArrival === 24 && first.cvFilename === 'my cv.pdf' && !('cvPath' in first) && !('senderHash' in first), JSON.stringify(first))
  check('their languages are listed, and no days', !('days' in first) && !('availableDays' in first) && /English/.test(first.languages) && first.organisation === 'Chulalongkorn University', JSON.stringify(first))
  const mail = (await S.admin.get('/api/admin/email-deliveries')).json
  check('a confirmation email is recorded', JSON.stringify(mail).includes('volunteer_application'), JSON.stringify(mail).slice(0, 200))
  check('applying again with the same email replaces the first', (await send({ email: 'Mali@iol2027.test', fullName: 'Mali Test / มาลี' })).status === 201 && (await list()).applications.length === before + 1)
  const mali = (await list()).applications.find((a) => a.email === 'mali@iol2027.test')
  const cv = await S.admin.get(`/api/admin/volunteer-applications/${mali.id}/cv`)
  check('the CV downloads', cv.status === 200 && cv.text.startsWith('%PDF-1.4') && /attachment/.test(cv.headers.get('content-disposition')))
  const zip = await S.admin.get('/api/admin/volunteer-applications/download.zip')
  check('every application downloads in one ZIP, a folder each', zip.status === 200 && zip.text.startsWith('PK') && ['All applications.csv', 'Mali Test มาลี (Thailand)/Application.pdf', 'Mali Test มาลี (Thailand)/CV.pdf'].every((name) => zip.text.includes(name)), `${zip.status}`)
  for (const [who, c] of [['a visitor', anon], ['a national representative', jp], ['Finance', S.finance], ['the viewer', S.viewer], ['the Jury coordinator', S.jurycoord]]) {
    const codes = await Promise.all(['', '/download.zip', `/${mali.id}/cv`].map(async (path) => (await c.get(`/api/admin/volunteer-applications${path}`)).status))
    check(`${who} cannot read the applications`, codes.every((status) => status === 401 || status === 403), codes.join())
  }
  check('Finance cannot remove an application (403)', (await S.finance.req('DELETE', `/api/admin/volunteer-applications/${mali.id}`)).status === 403)
  check('a third application from one email in a day is taken, a fourth is not (429)', (await send()).status === 201 && (await send()).status === 429)
  const again = (await list()).applications.find((a) => a.email === 'mali@iol2027.test')
  check('the admin removes an application', (await S.admin.req('DELETE', `/api/admin/volunteer-applications/${again.id}`)).status === 200 && (await list()).applications.length === before)
  check('a removed application is not found (404)', (await S.admin.get(`/api/admin/volunteer-applications/${again.id}/cv`)).status === 404 && (await S.admin.get('/api/admin/volunteer-applications/x/cv')).status === 404)

  const codes = await S.admin.get('/api/admin/invites/codes.pdf')
  check('the unused codes download as a PDF', codes.status === 200 && codes.text.startsWith('%PDF') && /invitation-codes/.test(codes.headers.get('content-disposition')))
  check('Finance cannot download the codes (403)', (await S.finance.get('/api/admin/invites/codes.pdf')).status === 403)
}

check('logout ends the session',(await tl.post('/api/auth/logout')).status === 204 && (await tl.get('/api/auth/me')).json.user === null)
const lock = new Client()
for (let i = 0; i < 5; i++) await lock.post('/api/auth/login', { email: 'nobody@iol2027.test', password: 'wrong-password-' + i })
// Nobody can find an invitation code by trying one after another: 50 wrong ones from one address and it has to wait.
const guesser = new Client(); guesser.from = '203.0.113.9'
const guesses = []
for (let i = 0; i < 50; i += 10) guesses.push(...await Promise.all(Array.from({ length: 10 }, (_, j) => (i < 40
  ? guesser.post('/api/registration/invite/verify', { code: `IOL2027-QQQ-${1000 + i + j}` })
  : guesser.post('/api/registration/team-leader-account', { inviteCode: `IOL2027-QQQ-${1000 + i + j}`, email: `guess${j}@iol2027.test`, password: 'a-long-enough-password' })).then((r) => r.status))))
const stopped = await Promise.all([guesser.post('/api/registration/invite/verify', { code: 'IOL2027-JUR-TEST' }), guesser.post('/api/registration/team-leader-account', { inviteCode: 'IOL2027-JUR-TEST', email: 'guess@iol2027.test', password: 'a-long-enough-password' })])
check('50 wrong codes from one address, at the check or at sign-up, and even a right one has to wait (429)', guesses.every((s) => s === 404) && stopped.every((r) => r.status === 429), `${guesses.join()} then ${stopped.map((r) => r.status)}`)
check('other addresses are not held up', (await new Client().post('/api/registration/invite/verify', { code: 'IOL2027-JUR-TEST' })).status === 200)
// Wrong passwords count against the one account, however its name was written.
for (const typed of ['welfare', 'welfare', 'welfare@iol2027.web.app', 'welfare@iol2027.web.app', 'WELFARE']) await new Client().post('/api/auth/login', { email: typed, password: 'wrong-password-123' })
check('a username cannot be tried again under its longer name (429)', (await new Client().post('/api/auth/login', { email: 'welfare@iol2027.ioling.org', password: PW })).status === 429)
check('6th failed sign-in within 15 minutes -> 429', (await lock.post('/api/auth/login', { email: 'nobody@iol2027.test', password: 'whatever-password' })).status === 429)

console.log(results.join('\n'))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
