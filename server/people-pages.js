// The website's Jury and Volunteers pages (1 Jan 2027): the people shown on each, in order, and the page's own text.
// Staff add someone who registered in the portal with one button. Their name and photo come along, and the photo is
// copied to the website's own files, so nobody has to download it and upload it again and the private upload is never
// served to the public. Anyone else can be typed in by hand.
//
// Consent comes first: someone from a registration can be added, and stays visible, only while their consent form says
// yes. It covers publication on the website (server/assets/consent). If the answer changes, or the registration is
// removed or cancelled, they disappear from the website by themselves and the back office says why.
import crypto from 'node:crypto'
import { HttpError, requireRole } from './auth.js'
import { checkPicture, cleanLink, flag, pictureUpload, text } from './content.js'
import { asyncHandler, insertAudit, query, requireDb, withTransaction } from './lib.js'
import { readUpload, removeUpload, saveUpload, uploadBuffer } from './storage.js'
import { fileSafe, inParts, zipStore } from './zip.js'

// kind: the registrations a page's people come from. roles: who keeps the page (super admins always may). The Jury
// coordinator keeps the Jury page only.
const PAGES = {
  jury: { kind: 'jury', photos: 'jury', roles: ['content_editor', 'registration_admin', 'jury_coordinator'] },
  volunteers: { kind: 'volunteer', photos: 'volunteer', roles: ['content_editor', 'registration_admin'] },
}
const MAX_SECTIONS = 8

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const version = (row) => new Date(row.updated_at).getTime().toString(36)

// May this person be shown? Someone typed in by hand, always. Someone from a registration, while it is there, not
// cancelled, and its consent form says yes.
const ALLOWED = `(NOT p.from_registration OR EXISTS (
  SELECT 1 FROM members am JOIN delegations ad ON ad.id = am.delegation_id
  WHERE am.id = p.member_id AND am.photo_consent IS TRUE AND ad.registration_status <> 'cancelled'))`
const ENTRIES = `SELECT p.*, ${ALLOWED} AS allowed, m.photo_consent, m.display_name AS registered_name,
    (SELECT a.id FROM attachments a WHERE a.member_id = p.member_id AND a.kind = 'photo' ORDER BY a.created_at DESC LIMIT 1) AS latest_photo_id
  FROM site_people p LEFT JOIN members m ON m.id = p.member_id`
const IN_ORDER = 'ORDER BY p.position, p.created_at'

/** The jury members or volunteers who have signed up, each with their newest photo and consent answer. */
const registered = async (page, memberId = null) => (await query(
  `SELECT m.id, m.display_name, m.photo_consent, a.id AS photo_id, a.stored_path, a.mime_type, a.size_bytes
   FROM members m JOIN delegations d ON d.id = m.delegation_id
   LEFT JOIN LATERAL (SELECT id, stored_path, mime_type, size_bytes FROM attachments WHERE member_id = m.id AND kind = 'photo' ORDER BY created_at DESC LIMIT 1) a ON true
   WHERE d.kind = $1 AND m.role = $1 AND d.registration_status <> 'cancelled' AND ($2::uuid IS NULL OR m.id = $2)
   ORDER BY m.display_name`, [PAGES[page].kind, memberId])).rows

/** Who of a page's registrations is on it already: member id → { id, shown }. For the back office's Jury and Volunteers lists. */
export async function websiteEntries(page) {
  const rows = (await query(`SELECT p.id, p.member_id, p.published, ${ALLOWED} AS allowed FROM site_people p WHERE p.page = $1 AND p.member_id IS NOT NULL`, [page])).rows
  return new Map(rows.map((row) => [row.member_id, { id: row.id, shown: row.published && row.allowed }]))
}

/** The registrations with a photo, in groups small enough for one download each. */
const photoParts = (people) => inParts(people.filter((person) => person.photo_id), (person) => person.size_bytes)
/** How many photos each part of the download holds, for the back office's buttons; empty while nobody has one. */
export const photoDownloads = async (page) => photoParts(await registered(page)).map((group) => group.length)

/* ------------------------------------------------------------------ */
/* What the public site receives                                       */
/* ------------------------------------------------------------------ */

const publicPerson = (row) => ({
  id: row.id, name: row.name, role: row.role, country: row.country, about: row.about,
  photoUrl: row.photo_path ? `/api/site/people/${row.page}/${row.id}/photo?v=${version(row)}` : null,
})
const textOut = (row) => (row ? { intro: row.intro, sections: row.sections } : null)
const savedText = async (page) => textOut((await query('SELECT intro, sections FROM site_page_texts WHERE page = $1', [page])).rows[0])

async function sendPhoto(res, { path, type, download }) {
  const stream = await readUpload(path)
  res.set({ 'Content-Type': type || 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-site' })
  if (download) {
    const name = `${fileSafe(download)}.${type === 'image/png' ? 'png' : 'jpg'}`
    res.set('Content-Disposition', `attachment; filename="photo.${type === 'image/png' ? 'png' : 'jpg'}"; filename*=UTF-8''${encodeURIComponent(name)}`)
  }
  stream.on('error', (error) => { console.error('photo read failed', error.message); if (!res.headersSent) res.status(404).end(); else res.destroy() })
  stream.pipe(res)
}

/** Registered before sessions, like the slides and the gallery: these answers never carry a cookie. */
export function registerPublicPeopleRoutes(app) {
  app.get('/api/site/people/:peoplePage', asyncHandler(async (req, res) => {
    const page = req.params.peoplePage
    if (!Object.hasOwn(PAGES, page)) throw new HttpError(404, 'Not found.')
    const [people, pageText] = await Promise.all([
      query(`${ENTRIES} WHERE p.page = $1 AND p.published AND ${ALLOWED} ${IN_ORDER}`, [page]), savedText(page)])
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ people: people.rows.map(publicPerson), text: pageText })
  }))

  // An hour, not for good as the gallery's photos are: someone who takes back their consent must really disappear.
  app.get('/api/site/people/:peoplePage/:personId/photo', asyncHandler(async (req, res) => {
    const { peoplePage: page, personId } = req.params
    const row = Object.hasOwn(PAGES, page) && UUID.test(personId)
      ? (await query(`SELECT p.photo_path, p.photo_type FROM site_people p WHERE p.page = $1 AND p.id = $2 AND p.published AND ${ALLOWED}`, [page, personId])).rows[0] : null
    if (!row?.photo_path) throw new HttpError(404, 'Not found.')
    res.set('Cache-Control', 'public, max-age=3600')
    await sendPhoto(res, { path: row.photo_path, type: row.photo_type })
  }))
}

/* ------------------------------------------------------------------ */
/* The back office                                                     */
/* ------------------------------------------------------------------ */

/** Why someone from a registration is not on the website although they are not hidden, or null. */
function blockedBy(row) {
  if (row.allowed) return null
  if (!row.member_id || row.photo_consent === true) return 'registration_gone'
  return row.photo_consent === false ? 'no_consent' : 'not_answered'
}

const staffPerson = (row) => ({
  id: row.id, name: row.name, role: row.role, country: row.country, about: row.about, published: row.published,
  shown: row.published && row.allowed, blockedBy: blockedBy(row), memberId: row.member_id,
  newerPhoto: Boolean(row.latest_photo_id) && row.latest_photo_id !== row.source_attachment_id,
  photoUrl: row.photo_path ? `/api/content/people/${row.page}/${row.id}/photo?v=${version(row)}` : null,
})

function personFields(body, current = {}) {
  const keep = (key, label, max, options) => (key in body || !('id' in current) ? text(body, key, label, max, options) : current[key])
  return {
    name: keep('name', 'Name', 120, { required: true }), role: keep('role', 'Role', 120), country: keep('country', 'Country', 120),
    about: keep('about', 'About', 600), published: flag(body.published, current.published ?? true),
  }
}

function cleanSections(value) {
  if (!Array.isArray(value)) throw new HttpError(400, 'Send the page’s sections as a list.')
  if (value.length > MAX_SECTIONS) throw new HttpError(400, `At most ${MAX_SECTIONS} sections.`)
  return value.map((section, i) => {
    const source = section && typeof section === 'object' ? section : {}
    const label = `Section ${i + 1}`
    const linkUrl = cleanLink(text(source, 'linkUrl', `${label}, link`, 500))
    return {
      heading: text(source, 'heading', `${label}, heading`, 160, { required: true }), body: text(source, 'body', `${label}, text`, 5000, { required: true }),
      linkUrl, linkLabel: linkUrl ? text(source, 'linkLabel', `${label}, link text`, 80) : null,
    }
  })
}

export function registerPeopleRoutes(app, { signedIn }) {
  const keeper = [...signedIn, (req, res, next) => (Object.hasOwn(PAGES, req.params.peoplePage)
    ? requireRole(...PAGES[req.params.peoplePage].roles)(req, res, next) : next(new HttpError(404, 'Not found.')))]
  app.param('personId', (_req, _res, next, value) => next(UUID.test(value) ? undefined : new HttpError(404, 'Not found.')))
  const audit = (req, eventType, entityId, details = {}) => insertAudit(requireDb(), { actorAccountId: req.user.id, eventType, entityType: 'site_person', entityId, details: { page: req.params.peoplePage, ...details } })
  // The content editor sees no registrations, so only the people who have agreed to be on the website.
  const consentedOnly = (req) => req.user.role === 'content_editor'

  const entry = async (req) => {
    const row = (await query(`${ENTRIES} WHERE p.page = $1 AND p.id = $2`, [req.params.peoplePage, req.params.personId])).rows[0]
    if (!row) throw new HttpError(404, 'This person is no longer on the page.')
    return row
  }

  /** Someone's registration, if it lets them be on the website: consent given. */
  async function consentedMember(page, memberId) {
    const person = UUID.test(String(memberId)) ? (await registered(page, memberId))[0] : null
    if (!person) throw new HttpError(404, 'This registration was not found. It may have been removed or cancelled.')
    if (person.photo_consent === false) throw new HttpError(409, `${person.display_name} did not consent on the consent form, so their name and photo cannot go on the website.`)
    if (person.photo_consent !== true) throw new HttpError(409, `${person.display_name} has not answered the consent form yet. They can go on the website once they have consented.`)
    return person
  }

  /** The website's own copy of an uploaded or registered photo. Every copy has a new name, so a changed photo is seen at once. */
  const storePhoto = (personId, buffer, mimetype) => saveUpload(`site/people/${personId}-${crypto.randomUUID()}${mimetype === 'image/png' ? '.png' : '.jpg'}`, { buffer, mimetype })
  async function copyRegistered(personId, person) {
    if (!person.photo_id) throw new HttpError(409, `${person.display_name} has not uploaded a photo yet.`)
    let buffer
    try { buffer = await uploadBuffer(person.stored_path) } catch (error) {
      console.error('registered photo could not be read', error.message)
      throw new HttpError(409, `The photo of ${person.display_name} could not be read. Ask them to upload it again, or choose a photo from your computer.`)
    }
    return { path: await storePhoto(personId, buffer, person.mime_type), type: person.mime_type, source: person.photo_id }
  }
  async function storeUploaded(personId, file, source) {
    checkPicture(file, { label: 'Photo', min: 400 })
    return { path: await storePhoto(personId, file.buffer, 'image/jpeg'), type: 'image/jpeg', source }
  }

  /** Puts someone in a place on the page (1 is first), or last. */
  async function setPlace(client, page, personId, place) {
    const ids = (await client.query('SELECT p.id FROM site_people p WHERE p.page = $1 AND p.id <> $2 ORDER BY p.position, p.created_at FOR UPDATE', [page, personId])).rows.map((row) => row.id)
    ids.splice(Number.isInteger(place) && place >= 1 ? Math.min(place - 1, ids.length) : ids.length, 0, personId)
    await client.query('UPDATE site_people p SET position = o.n FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n) WHERE p.id = o.id', [ids])
  }
  const placeOf = (body) => (body.place === undefined || body.place === '' ? null : Number(body.place))

  app.get('/api/content/people/:peoplePage', ...keeper, asyncHandler(async (req, res) => {
    const page = req.params.peoplePage
    const [entries, people, pageText] = await Promise.all([query(`${ENTRIES} WHERE p.page = $1 ${IN_ORDER}`, [page]), registered(page), savedText(page)])
    const here = new Set(entries.rows.map((row) => row.member_id).filter(Boolean))
    const rest = people.filter((person) => !here.has(person.id))
    const ready = rest.filter((person) => person.photo_consent === true && person.photo_id)
    res.json({
      people: entries.rows.map(staffPerson), text: pageText,
      ready: ready.map((person) => ({ memberId: person.id, name: person.display_name, photoId: person.photo_id })),
      // How many more have signed up but cannot be added yet, and why.
      waiting: {
        total: rest.length - ready.length, declined: rest.filter((person) => person.photo_consent === false).length,
        noAnswer: rest.filter((person) => person.photo_consent === null).length, noPhoto: rest.filter((person) => person.photo_consent === true && !person.photo_id).length,
      },
    })
  }))

  app.post('/api/content/people/:peoplePage', ...keeper, pictureUpload.single('photo'), asyncHandler(async (req, res) => {
    const page = req.params.peoplePage
    const body = req.body ?? {}
    const person = body.memberId ? await consentedMember(page, body.memberId) : null
    if (person && (await query('SELECT 1 FROM site_people WHERE page = $1 AND member_id = $2', [page, person.id])).rowCount) throw new HttpError(409, `${person.display_name} is on the page already.`)
    const fields = personFields(body)
    const id = crypto.randomUUID()
    const photo = req.file ? await storeUploaded(id, req.file, person?.photo_id ?? null) : person ? await copyRegistered(id, person) : null
    try {
      await withTransaction(async (client) => {
        await client.query(
          `INSERT INTO site_people (id, page, member_id, from_registration, name, role, country, about, published, photo_path, photo_type, source_attachment_id, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [id, page, person?.id ?? null, Boolean(person), fields.name, fields.role, fields.country, fields.about, fields.published, photo?.path ?? null, photo?.type ?? null, photo?.source ?? null, req.user.id])
        await setPlace(client, page, id, placeOf(body))
      })
    } catch (error) {
      if (photo) await removeUpload(photo.path).catch(() => {})
      // Two people pressing the button at once: the second finds them there already.
      if (error.code === '23505') throw new HttpError(409, `${person?.display_name ?? fields.name} is on the page already.`)
      throw error
    }
    await audit(req, 'site_person_added', id, { name: fields.name })
    res.status(201).json({ person: staffPerson((await query(`${ENTRIES} WHERE p.id = $1`, [id])).rows[0]) })
  }))

  // Before the routes with a person's id, which these addresses would otherwise look like.
  app.put('/api/content/people/:peoplePage/order', ...keeper, asyncHandler(async (req, res) => {
    const page = req.params.peoplePage
    const ids = req.body?.ids
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !UUID.test(id))) throw new HttpError(400, 'Send the people in their new order.')
    const known = (await query('SELECT id FROM site_people WHERE page = $1', [page])).rows.map((row) => row.id)
    if (ids.length !== known.length || !known.every((id) => ids.includes(id))) throw new HttpError(409, 'The people on the page changed meanwhile. Reload the page and try again.')
    await query('UPDATE site_people p SET position = o.n FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n) WHERE p.id = o.id', [ids])
    await audit(req, 'site_people_reordered', null)
    res.json({ people: (await query(`${ENTRIES} WHERE p.page = $1 ${IN_ORDER}`, [page])).rows.map(staffPerson) })
  }))

  app.put('/api/content/people/:peoplePage/text', ...keeper, asyncHandler(async (req, res) => {
    const page = req.params.peoplePage
    const body = req.body ?? {}
    const intro = text(body, 'intro', 'Introduction', 600, { required: true })
    const sections = cleanSections(body.sections)
    await query(
      `INSERT INTO site_page_texts (page, intro, sections, updated_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (page) DO UPDATE SET intro = EXCLUDED.intro, sections = EXCLUDED.sections, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [page, intro, JSON.stringify(sections), req.user.id])
    await audit(req, 'site_page_text_changed', null)
    res.json({ text: { intro, sections } })
  }))

  // Back to the text the website was built with.
  app.delete('/api/content/people/:peoplePage/text', ...keeper, asyncHandler(async (req, res) => {
    await query('DELETE FROM site_page_texts WHERE page = $1', [req.params.peoplePage])
    await audit(req, 'site_page_text_reset', null)
    res.status(204).end()
  }))

  // Everyone's photo in one ZIP. Those whose consent form does not say yes are in folders that say so.
  app.get('/api/content/people/:peoplePage/photos.zip', ...keeper, asyncHandler(async (req, res) => {
    const page = req.params.peoplePage
    const groups = photoParts((await registered(page)).filter((person) => person.photo_consent === true || !consentedOnly(req)))
    const part = Number(req.query.part ?? 1)
    const group = groups[part - 1]
    if (!group) throw new HttpError(404, 'There are no photos to download yet.')
    const root = `IOL 2027 ${PAGES[page].photos} photos${groups.length > 1 ? `, part ${part} of ${groups.length}` : ''}`
    const used = new Set()
    const files = []
    // A few at a time: quick for a long list, without opening every file at once.
    for (let i = 0; i < group.length; i += 8) {
      files.push(...await Promise.all(group.slice(i, i + 8).map(async (person) => {
        const folder = person.photo_consent === true ? '' : person.photo_consent === false ? 'Did not consent - do not publish/' : 'Consent form not answered yet/'
        const extension = person.mime_type === 'image/png' ? 'png' : 'jpg'
        let name = `${root}/${folder}${fileSafe(person.display_name)}`
        for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${root}/${folder}${fileSafe(person.display_name)} (${n})`
        used.add(name.toLowerCase())
        try { return { name: `${name}.${extension}`, content: await uploadBuffer(person.stored_path) } } catch (error) {
          console.error('a photo could not be read', error.message)
          return { name: `${name} could not be read.txt`, content: Buffer.from('Ask this person to upload their photo again in the portal.\r\n') }
        }
      })))
    }
    await audit(req, 'photos_downloaded', null, { count: group.length })
    res.set('Content-Type', 'application/zip')
    res.set('Content-Disposition', `attachment; filename="IOL2027-${PAGES[page].photos}-photos${groups.length > 1 ? `-part-${part}` : ''}.zip"`)
    res.send(zipStore(files))
  }))

  // A registered person's own photo, to see it in the back office, or with ?download=1 to keep.
  app.get('/api/content/people/:peoplePage/registered/:memberId/photo', ...keeper, asyncHandler(async (req, res) => {
    const person = (await registered(req.params.peoplePage, req.params.memberId))[0]
    if (!person?.photo_id || (consentedOnly(req) && person.photo_consent !== true)) throw new HttpError(404, 'This person has no photo yet.')
    res.set('Cache-Control', 'private, max-age=300')
    await sendPhoto(res, { path: person.stored_path, type: person.mime_type, download: req.query.download ? person.display_name : null })
  }))

  app.get('/api/content/people/:peoplePage/:personId/photo', ...keeper, asyncHandler(async (req, res) => {
    const row = await entry(req)
    if (!row.photo_path) throw new HttpError(404, 'This person has no photo yet.')
    res.set('Cache-Control', 'private, max-age=300')
    await sendPhoto(res, { path: row.photo_path, type: row.photo_type, download: req.query.download ? row.name : null })
  }))

  // photo: a new file, or "registration" for the newest one they uploaded in the portal, or "none".
  app.patch('/api/content/people/:peoplePage/:personId', ...keeper, pictureUpload.single('photo'), asyncHandler(async (req, res) => {
    const page = req.params.peoplePage
    const current = await entry(req)
    const body = req.body ?? {}
    const fields = personFields(body, current)
    let photo = { path: current.photo_path, type: current.photo_type, source: current.source_attachment_id }
    // The newest registered photo counts as seen when staff choose their own, so it is not offered again.
    if (req.file) photo = await storeUploaded(current.id, req.file, current.latest_photo_id)
    else if (body.photo === 'registration') photo = await copyRegistered(current.id, await consentedMember(page, current.member_id))
    else if (body.photo === 'none') photo = { path: null, type: null, source: current.latest_photo_id }
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE site_people SET name = $2, role = $3, country = $4, about = $5, published = $6, photo_path = $7, photo_type = $8, source_attachment_id = $9, updated_at = now() WHERE id = $1`,
        [current.id, fields.name, fields.role, fields.country, fields.about, fields.published, photo.path, photo.type, photo.source])
      if (placeOf(body) !== null) await setPlace(client, page, current.id, placeOf(body))
    })
    if (current.photo_path && current.photo_path !== photo.path) await removeUpload(current.photo_path).catch((error) => console.error('old photo not removed', error.message))
    await audit(req, 'site_person_changed', current.id, { name: fields.name })
    res.json({ person: staffPerson((await query(`${ENTRIES} WHERE p.id = $1`, [current.id])).rows[0]) })
  }))

  app.delete('/api/content/people/:peoplePage/:personId', ...keeper, asyncHandler(async (req, res) => {
    const row = (await query('DELETE FROM site_people WHERE page = $1 AND id = $2 RETURNING id, name, photo_path', [req.params.peoplePage, req.params.personId])).rows[0]
    if (!row) throw new HttpError(404, 'This person is no longer on the page.')
    if (row.photo_path) await removeUpload(row.photo_path).catch((error) => console.error('photo not removed', error.message))
    await audit(req, 'site_person_removed', row.id, { name: row.name })
    res.status(204).end()
  }))
}
