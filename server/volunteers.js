// Volunteer applications (meeting of 24 Dec 2026): the form on the website's Volunteers page, the confirmation email, and
// the back office list with its download for the people who choose. Someone who is chosen gets the volunteer code and
// registers in the portal like before; an application on its own gives no account.
//
// The fields are a first version until the organisers confirm the final list.
import crypto from 'node:crypto'
import multer from 'multer'
import PDFDocument from 'pdfkit'
import { HttpError, requireRole } from './auth.js'
import { buildVolunteerApplicationEmail, sendEmail } from './email.js'
import { cleanNationality, countryCode } from './identity.js'
import { fontFor, registerFonts } from './invoice-pdf.js'
import { ADULT_AGE, asyncHandler, camelizeRows, insertAudit, isEmail, query, requireDb, withTransaction } from './lib.js'
import { cleanPhone, formatPhone } from './phone.js'
import { readUpload, removeUpload, saveUpload } from './storage.js'
import { zipStore } from './zip.js'

const MAX_CV_BYTES = 10 * 1024 * 1024
// One download holds about this much: the website's host does not pass on very large files, and the server builds each
// one in memory. More than that comes as part 1, part 2 and so on.
const MAX_ZIP_BYTES = 22 * 1024 * 1024
// The form is open to anyone, and each application sends an email, so a sender, an address and the form as a whole each
// have a limit per hour or day. They are far above what real applicants need.
const PER_SENDER_HOUR = 10
const PER_EMAIL_DAY = 3
const EVERYONE_HOUR = 200

const cvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CV_BYTES, files: 1, fields: 40, fieldSize: 20 * 1024 },
  fileFilter: (_req, file, callback) => {
    // Browsers send file names in UTF-8, but multer reads them as Latin-1 (see index.js).
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8')
    if (file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname)) callback(null, true)
    else callback(new HttpError(400, 'CV: the file must be a PDF.'))
  },
})

/** 21 to 28 July 2027: the days of the Olympiad. */
const EVENT_DAYS = [21, 22, 23, 24, 25, 26, 27, 28]
/** "21 to 28 July (every day)", "21 to 24 and 27 July". */
function daysText(days) {
  if (!days?.length) return ''
  if (days.length === EVENT_DAYS.length) return '21 to 28 July (every day)'
  const runs = []
  for (const day of days) { const last = runs.at(-1); if (last && day === last[1] + 1) last[1] = day; else runs.push([day, day]) }
  const words = runs.map(([from, to]) => (from === to ? String(from) : to === from + 1 ? `${from}, ${to}` : `${from} to ${to}`))
  return `${words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]} July`
}

/** Checks the form's answers. Every problem names its field, so the form can show each beside its own question. */
function readApplication(body, file) {
  const problems = {}
  const read = (key, max) => {
    const value = String(body[key] ?? '').replace(/\r\n?/g, '\n').trim()
    if (value.length > max) problems[key] = `Please keep this to ${max.toLocaleString('en-US')} characters.`
    return value
  }
  const fullName = read('fullName', 120).replace(/\s+/g, ' ')
  if (!fullName) problems.fullName = 'Enter your full name.'
  const email = read('email', 200).toLowerCase()
  if (!isEmail(email)) problems.email = 'Enter your email, like name@example.com.'
  const country = cleanNationality(read('country', 100))
  if (!country) problems.country = 'Choose the country you live in.'
  const phone = cleanPhone(read('phone', 40), country ? countryCode(country) : undefined)
  if (!phone) problems.phone = 'Enter your full phone number with its country code, like +66 81 234 5678.'
  const ageText = read('age', 10)
  const age = Number(ageText)
  if (!/^\d{1,3}$/.test(ageText) || age > 100) problems.age = 'Enter your age on 21 July 2027, in years.'
  else if (age < ADULT_AGE) problems.age = 'You must be 20 or over on 21 July 2027.'
  const organisation = read('organisation', 160).replace(/\s+/g, ' ')
  const languages = read('languages', 300).replace(/\s+/g, ' ')
  if (!languages) problems.languages = 'Enter the languages you speak.'
  const days = EVENT_DAYS.filter((day) => [body.days ?? []].flat().map(String).includes(String(day)))
  if (!days.length) problems.days = 'Choose the days you can help.'
  const about = read('about', 2000)
  if (!file?.buffer?.length) problems.cv = file ? 'This file is empty. Choose your CV again.' : 'Add your CV as a PDF.'
  else if (!file.buffer.subarray(0, 1024).includes('%PDF')) problems.cv = 'This PDF cannot be read. Export it again.'
  if (body.consent !== 'yes') problems.consent = 'Tick this box to send your application.'
  return { problems, application: { fullName, email, phone, country, age, organisation: organisation || null, languages, days, about: about || null } }
}

const when = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })

/** One applicant's answers on a page, to read beside their CV. */
function applicationPdf(a, cvFilename) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 56, left: 56, right: 56 }, info: { Title: `IOL 2027 volunteer application, ${a.fullName}`, Author: 'IOL 2027' } })
  registerFonts(doc)
  const chunks = []
  doc.on('data', (chunk) => chunks.push(chunk))
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject) })
  const width = doc.page.width - 112
  const write = (text, font, size, options = {}) => doc.font(fontFor(font, text)).fontSize(size).text(text, 56, doc.y, { width, ...options })
  doc.fillColor('#574e5c'); write('IOL 2027 volunteer application', 'Regular', 10)
  doc.moveDown(0.4)
  doc.fillColor('#160c1b'); write(a.fullName, 'Bold', 20)
  doc.moveDown(0.8)
  for (const [label, value] of [
    ['Email', a.email], ['Phone', formatPhone(a.phone)], ['Country', a.country], ['Age on 21 July 2027', String(a.age)],
    ['University or workplace', a.organisation || 'Left blank'], ['Languages', a.languages], ['Days they can help', daysText(a.days)], ['CV', cvFilename], ['Sent', when(new Date())],
    ['About the applicant', a.about || 'Left blank'],
  ]) {
    doc.fillColor('#574e5c'); write(label, 'Regular', 10)
    doc.fillColor('#160c1b'); write(value, 'Regular', 12, { lineGap: 2 })
    doc.moveDown(0.7)
  }
  doc.end()
  return done
}

/** A name safe for a folder or file on Windows, macOS and Google Drive. */
const fileSafe = (text, max = 60) => String(text).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '') || 'Applicant'

const csvCell = (value) => {
  let text = String(value ?? '')
  // A cell starting with = + - @ would run as a formula when opened in a spreadsheet.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

async function toBuffer(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

const listed = () => query('SELECT * FROM volunteer_applications WHERE replaced_at IS NULL ORDER BY number').then((result) => result.rows)

/** The applications in groups small enough for one download each. */
function parts(applications) {
  const out = []
  let size = 0
  for (const a of applications) {
    const own = a.cv_size + 60_000
    if (!out.length || size + own > MAX_ZIP_BYTES) { out.push([]); size = 0 }
    out[out.length - 1].push(a); size += own
  }
  return out
}

export function registerVolunteerRoutes(app, { signedIn }) {
  app.post('/api/volunteers/applications', cvUpload.single('cv'), asyncHandler(async (req, res) => {
    const body = req.body ?? {}
    // A field people do not see: only programs that fill in every field write in it. They get the same answer as anyone.
    if (String(body.website ?? '').trim()) return res.status(201).json({ received: true })
    const { problems, application: a } = readApplication(body, req.file)
    if (Object.keys(problems).length) return res.status(400).json({ error: 'Some answers need another look.', fields: problems })

    const sender = crypto.createHash('sha256').update(`iol2027:${req.ip ?? ''}`).digest('hex')
    const recent = (await query(
      `SELECT count(*) FILTER (WHERE sender_hash = $1 AND created_at > now() - interval '1 hour')::int AS from_sender,
         count(*) FILTER (WHERE lower(email) = $2)::int AS from_email,
         count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS from_everyone
       FROM volunteer_applications WHERE created_at > now() - interval '1 day'`, [sender, a.email],
    )).rows[0]
    if (recent.from_sender >= PER_SENDER_HOUR || recent.from_email >= PER_EMAIL_DAY || recent.from_everyone >= EVERYONE_HOUR) {
      throw new HttpError(429, 'We have received several applications from here already. Please try again tomorrow, or write to iol2027.th@gmail.com.')
    }

    const cvFilename = req.file.originalname.slice(0, 200)
    const folder = crypto.randomUUID()
    const save = (kind, buffer) => saveUpload(`volunteer-applications/${folder}/${kind}.pdf`, { buffer, mimetype: 'application/pdf' })
    const paths = []
    try {
      paths.push(await save('cv', req.file.buffer))
      paths.push(await save('application', await applicationPdf(a, cvFilename)))
      await withTransaction(async (client) => {
        await client.query('UPDATE volunteer_applications SET replaced_at = now() WHERE lower(email) = $1 AND replaced_at IS NULL', [a.email])
        await client.query(
          `INSERT INTO volunteer_applications (full_name, email, phone, country, age_on_arrival, organisation, languages, available_days, about, cv_filename, cv_size, sender_hash, cv_path, application_path)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [a.fullName, a.email, a.phone, a.country, a.age, a.organisation, a.languages, a.days, a.about, cvFilename, req.file.size, sender, ...paths],
        )
      })
    } catch (error) {
      for (const path of paths) await removeUpload(path).catch(() => {})
      throw error
    }
    // The application is in whatever happens to the email; one that fails is tried again later.
    const { subject, html } = buildVolunteerApplicationEmail({ ...a, phone: formatPhone(a.phone), days: daysText(a.days), cvFilename })
    await sendEmail({ pool: requireDb(), to: a.email, subject, html, purpose: 'volunteer_application', retry: true })
      .catch((error) => console.error('volunteer application email failed', error.message))
    res.status(201).json({ received: true })
  }))

  const admin = [...signedIn, requireRole('registration_admin')]
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const one = async (id) => {
    const row = UUID.test(id) ? (await query('SELECT * FROM volunteer_applications WHERE id = $1', [id])).rows[0] : null
    if (!row) throw new HttpError(404, 'This application was not found. It may have been removed.')
    return row
  }

  app.get('/api/admin/volunteer-applications', ...admin, asyncHandler(async (_req, res) => {
    const rows = await listed()
    res.json({
      applications: camelizeRows(rows.map(({ cv_path, application_path, sender_hash, replaced_at, ...row }) => ({ ...row, phone: formatPhone(row.phone), days: daysText(row.available_days) }))),
      downloads: parts(rows).map((group) => ({ from: group[0].number, to: group[group.length - 1].number, count: group.length })),
    })
  }))

  // A folder per applicant with their answers and CV, and one list of everyone: ready to put in Google Drive.
  app.get('/api/admin/volunteer-applications/download.zip', ...admin, asyncHandler(async (req, res) => {
    const rows = await listed()
    const groups = parts(rows)
    const part = Number(req.query.part ?? 1)
    const group = groups[part - 1]
    if (!group) throw new HttpError(404, 'There are no applications to download.')
    const root = `IOL 2027 volunteer applications${groups.length > 1 ? `, part ${part} of ${groups.length}` : ''}`
    const header = ['Number', 'Name', 'Country', 'Age on 21 July 2027', 'Email', 'Phone', 'University or workplace', 'Languages', 'Days they can help', 'About', 'CV', 'Sent']
    const lines = rows.map((a) => [a.number, a.full_name, a.country, a.age_on_arrival, a.email, formatPhone(a.phone), a.organisation, a.languages, daysText(a.available_days), a.about, a.cv_filename, when(a.created_at)])
    const files = [{ name: `${root}/All applications.csv`, content: Buffer.from(`\ufeff${[header, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`, 'utf8') }]
    // A file that cannot be read must not stop everyone else's download.
    const fetchFile = async (a, path, name) => {
      const folder = `${root}/${String(a.number).padStart(3, '0')} ${fileSafe(a.full_name)} (${fileSafe(a.country, 40)})`
      try { return { name: `${folder}/${name}.pdf`, content: await toBuffer(await readUpload(path)) } } catch (error) {
        console.error(`${name} of application ${a.number} could not be read`, error.message)
        return { name: `${folder}/${name} could not be read.txt`, content: Buffer.from('Ask the applicant to send the form again.\r\n') }
      }
    }
    // A few people at a time: quick for a long list, without opening every file at once.
    for (let i = 0; i < group.length; i += 8) {
      const some = await Promise.all(group.slice(i, i + 8).map((a) => Promise.all([fetchFile(a, a.application_path, 'Application'), fetchFile(a, a.cv_path, 'CV')])))
      files.push(...some.flat())
    }
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: 'volunteer_applications_downloaded', entityType: 'volunteer_application', details: { count: group.length, part } })
    res.set('Content-Type', 'application/zip')
    res.set('Content-Disposition', `attachment; filename="IOL2027-volunteer-applications${groups.length > 1 ? `-part-${part}` : ''}-${new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)}.zip"`)
    res.send(zipStore(files))
  }))

  app.get('/api/admin/volunteer-applications/:id/cv', ...admin, asyncHandler(async (req, res) => {
    const a = await one(req.params.id)
    const stream = await readUpload(a.cv_path)
    res.set('Content-Type', 'application/pdf')
    res.set('Content-Disposition', `attachment; filename="CV-${String(a.number).padStart(3, '0')}.pdf"; filename*=UTF-8''${encodeURIComponent(`${fileSafe(a.full_name)} - CV.pdf`)}`)
    stream.on('error', () => { if (!res.headersSent) res.status(404).json({ error: 'This CV could not be read.' }); else res.destroy() })
    stream.pipe(res)
  }))

  // For a test or an unwanted entry, and for someone who asks for their details to be removed: the file goes too.
  app.delete('/api/admin/volunteer-applications/:id', ...admin, asyncHandler(async (req, res) => {
    const a = await one(req.params.id)
    const removed = (await query('DELETE FROM volunteer_applications WHERE lower(email) = lower($1) RETURNING cv_path, application_path', [a.email])).rows
    for (const path of removed.flatMap((row) => [row.cv_path, row.application_path])) await removeUpload(path).catch((error) => console.error('file not removed', error.message))
    await insertAudit(requireDb(), { actorAccountId: req.user.id, eventType: 'volunteer_application_removed', entityType: 'volunteer_application', entityId: a.id, details: { number: a.number } })
    res.json({ removed: true })
  }))
}
