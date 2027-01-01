// The website's own content, kept by content editors (meeting of 1 Dec 2026): the homepage slides and the gallery.
// The public site reads it with the /api/site routes, which need no account; editors change it with /api/content.
import crypto from 'node:crypto'
import multer from 'multer'
import { HttpError, requireRole } from './auth.js'
import { asyncHandler, insertAudit, query, requireDb } from './lib.js'
import { readUpload, removeUpload, saveUpload } from './storage.js'

export const GALLERY_TAGS = ['activities', 'competition', 'students']
// The Gallery page's albums: the eight days of the Olympiad, then the three venues. The website names them
// (src/galleryAlbums.ts); keep the two lists the same.
export const GALLERY_ALBUMS = ['day-01', 'day-02', 'day-03', 'day-04', 'day-05', 'day-06', 'day-07', 'day-08', 'hotel', 'kasetsart', 'chulalongkorn']

// Pictures arrive as JPEG: the editor's browser turns any photo (JPG, PNG, WEBP or HEIC) into one, at most 2560 pixels
// on its long side, and makes the small copy for the grid. Nothing is cropped.
const MAX_EDGE = 2560
const MIN_EDGE = 1000
const THUMB_EDGE = 900
export const pictureUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, callback) => (file.mimetype === 'image/jpeg' ? callback(null, true) : callback(new HttpError(400, 'Upload the picture from the form, which saves it as a JPG.'))),
})

/** The width and height written in a JPEG's frame header, or null when the file is not a readable JPEG. */
export function jpegSize(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null
  let at = 2
  while (at + 9 < buffer.length) {
    if (buffer[at] !== 0xff) { at += 1; continue }
    const marker = buffer[at + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) { at += marker === 0xff ? 1 : 2; continue }
    const length = buffer.readUInt16BE(at + 2)
    // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buffer.readUInt16BE(at + 5), width: buffer.readUInt16BE(at + 7) }
    at += 2 + length
  }
  return null
}

export function checkPicture(file, { label, min = MIN_EDGE, max = MAX_EDGE }) {
  const size = jpegSize(file?.buffer)
  if (!size) throw new HttpError(400, `${label}: the file is not a readable JPG. Choose the picture again.`)
  const long = Math.max(size.width, size.height)
  if (long > max) throw new HttpError(400, `${label}: at most ${max} pixels on the long side.`)
  if (long < min) throw new HttpError(400, `${label}: the picture is too small (${size.width} × ${size.height} pixels). Use one at least ${min} pixels on the long side.`)
  return size
}

const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
const bangkokToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })

export function text(body, key, label, max, { required = false } = {}) {
  const value = body[key]
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `${label}: fill this in.`)
    return null
  }
  if (typeof value !== 'string') throw new HttpError(400, `${label}: write it as text.`)
  // A browser sends a form's line breaks as CR LF; they are kept, and counted, as one.
  const trimmed = value.replace(/\r\n?/g, '\n').trim()
  if (required && !trimmed) throw new HttpError(400, `${label}: fill this in.`)
  if (trimmed.length > max) throw new HttpError(400, `${label}: at most ${max} characters.`)
  return trimmed || null
}

/** true/false from JSON, or "true"/"false" from a form. */
export const flag = (value, fallback) => (value === undefined ? fallback : value === true || value === 'true' || value === 'on')

/** A link a slide may point to: a page on this site ("/registration") or a web address. */
export function cleanLink(value) {
  if (!value) return null
  if (/^\/(?!\/)[^\s]*$/.test(value)) return value
  try {
    const url = new URL(value)
    if (['https:', 'http:'].includes(url.protocol)) return url.href
  } catch { /* not a URL */ }
  throw new HttpError(400, 'Link: use a page on this site, such as /registration, or a full address starting with https://.')
}

/** The 11-character id in any usual YouTube address, or null. */
export function youtubeId(value) {
  if (typeof value !== 'string') return null
  let url
  try { url = new URL(value.trim()) } catch { return null }
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  const id = host === 'youtu.be' ? url.pathname.slice(1)
    : host === 'youtube.com' || host === 'youtube-nocookie.com'
      ? (url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1])
      : null
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null
}

function cleanTags(value) {
  // From a form the tags come as one comma-separated field; from JSON, as a list.
  const list = value === undefined || value === null || value === '' ? [] : Array.isArray(value) ? value : String(value).split(',')
  const tags = [...new Set(list.map((tag) => String(tag).trim()).filter(Boolean))]
  const unknown = tags.find((tag) => !GALLERY_TAGS.includes(tag))
  if (unknown) throw new HttpError(400, `Tags: choose from Activities, Competition and Students.`)
  return tags
}

function cleanAlbums(value) {
  const list = value === undefined || value === null || value === '' ? [] : Array.isArray(value) ? value : String(value).split(',')
  const albums = [...new Set(list.map((album) => String(album).trim()).filter(Boolean))]
  if (albums.some((album) => !GALLERY_ALBUMS.includes(album))) throw new HttpError(400, 'Albums: choose from the days of the Olympiad and the three venues.')
  // Kept in the Gallery page's order, whatever order they were ticked in.
  return GALLERY_ALBUMS.filter((album) => albums.includes(album))
}

function cleanTakenOn(value) {
  if (!isDate(value)) throw new HttpError(400, 'Date: choose the day the photo or video was taken.')
  if (value < '2024-01-01' || value > bangkokToday()) throw new HttpError(400, 'Date: the day cannot be in the future.')
  return value
}

/* ------------------------------------------------------------------ */
/* What the public site receives                                       */
/* ------------------------------------------------------------------ */

const version = (row) => new Date(row.updated_at).getTime().toString(36)

const slideOut = (row) => ({
  id: row.id, position: row.position, tag: row.tag, shownDate: row.shown_date, title: row.title, body: row.body,
  linkUrl: row.link_url, linkLabel: row.link_label, published: row.published,
  imageUrl: row.image_path ? `/api/site/media/slide/${row.id}?v=${version(row)}` : null,
})

const itemOut = (row) => ({
  id: row.id, kind: row.kind, takenOn: row.taken_on, caption: row.caption, tags: row.tags, albums: row.albums, credit: row.credit,
  width: row.width, height: row.height, published: row.published, createdAt: row.created_at,
  imageUrl: row.kind === 'photo' ? `/api/site/media/photo/${row.id}` : null,
  thumbUrl: row.kind === 'photo' ? `/api/site/media/thumb/${row.id}` : `https://i.ytimg.com/vi/${row.video_id}/hqdefault.jpg`,
  videoId: row.video_id,
})

// Dates as YYYY-MM-DD, not timestamps, whatever the server's time zone.
const DATE_COLUMNS = `to_char(shown_date, 'YYYY-MM-DD') AS shown_date`
const SLIDES = `SELECT id, position, tag, ${DATE_COLUMNS}, title, body, link_url, link_label, image_path, published, updated_at FROM site_slides`
const ITEMS = `SELECT id, kind, to_char(taken_on, 'YYYY-MM-DD') AS taken_on, caption, tags, albums, credit, image_path, thumb_path, width, height, video_id, published, created_at, updated_at FROM gallery_items`

/** Routes anyone may read. Registered before sessions, so these answers never carry a cookie and the CDN can keep them. */
export function registerPublicContentRoutes(app) {
  app.get('/api/site/slides', asyncHandler(async (_req, res) => {
    const rows = (await query(`${SLIDES} WHERE published ORDER BY position, created_at`)).rows
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ slides: rows.map(slideOut) })
  }))

  app.get('/api/site/gallery', asyncHandler(async (_req, res) => {
    const rows = (await query(`${ITEMS} WHERE published ORDER BY taken_on DESC, created_at DESC`)).rows
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ items: rows.map(itemOut), tags: GALLERY_TAGS, albums: GALLERY_ALBUMS })
  }))

  app.get('/api/site/media/:variant/:mediaId', asyncHandler(async (req, res) => {
    const { variant, mediaId } = req.params
    if (!/^[0-9a-f-]{36}$/i.test(mediaId) || !['slide', 'photo', 'thumb'].includes(variant)) throw new HttpError(404, 'Not found.')
    const row = variant === 'slide'
      ? (await query('SELECT image_path AS path FROM site_slides WHERE id = $1', [mediaId])).rows[0]
      : (await query(`SELECT ${variant === 'thumb' ? 'thumb_path' : 'image_path'} AS path FROM gallery_items WHERE id = $1`, [mediaId])).rows[0]
    if (!row?.path) throw new HttpError(404, 'Not found.')
    const stream = await readUpload(row.path)
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-site' })
    stream.on('error', (error) => { console.error('media read failed', error.message); if (!res.headersSent) res.status(404).end(); else res.destroy() })
    stream.pipe(res)
  }))
}

/* ------------------------------------------------------------------ */
/* Editors                                                             */
/* ------------------------------------------------------------------ */

export function registerContentRoutes(app, { signedIn }) {
  const editor = [...signedIn, requireRole('content_editor')]
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  app.param(['slideId', 'itemId'], (_req, _res, next, value) => next(UUID.test(value) ? undefined : new HttpError(404, 'Not found.')))
  const audit = (req, eventType, entityType, entityId, details = {}) => insertAudit(requireDb(), { actorAccountId: req.user.id, eventType, entityType, entityId, details })

  /* Homepage slides ------------------------------------------------- */

  function slideFields(body, current = {}) {
    const title = text(body, 'title', 'Heading', 120, { required: !current.title || 'title' in body }) ?? current.title
    const linkUrl = 'linkUrl' in body ? cleanLink(text(body, 'linkUrl', 'Link', 500)) : current.link_url ?? null
    const shownDate = 'shownDate' in body ? (body.shownDate ? (isDate(body.shownDate) ? body.shownDate : (() => { throw new HttpError(400, 'Date: choose it in the calendar.') })()) : null) : current.shown_date ?? null
    return {
      tag: 'tag' in body ? text(body, 'tag', 'Label', 40) : current.tag ?? null,
      shown_date: shownDate,
      title,
      body: 'body' in body ? text(body, 'body', 'Text', 400) : current.body ?? null,
      link_url: linkUrl,
      link_label: linkUrl ? ('linkLabel' in body ? text(body, 'linkLabel', 'Link text', 40) : current.link_label ?? null) : null,
      published: flag(body.published, current.published ?? true),
    }
  }

  async function saveSlideImage(slideId, file) {
    checkPicture(file, { label: 'Picture' })
    return saveUpload(`site/slides/${slideId}-${crypto.randomUUID()}.jpg`, file)
  }

  app.get('/api/content/slides', ...editor, asyncHandler(async (_req, res) => {
    const rows = (await query(`${SLIDES} ORDER BY position, created_at`)).rows
    res.json({ slides: rows.map(slideOut) })
  }))

  app.post('/api/content/slides', ...editor, pictureUpload.single('image'), asyncHandler(async (req, res) => {
    const fields = slideFields(req.body ?? {})
    const id = crypto.randomUUID()
    const imagePath = req.file ? await saveSlideImage(id, req.file) : null
    const row = (await query(
      `INSERT INTO site_slides (id, position, tag, shown_date, title, body, link_url, link_label, published, image_path, image_type, created_by)
       VALUES ($1, (SELECT COALESCE(max(position), 0) + 1 FROM site_slides), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, position, tag, to_char(shown_date, 'YYYY-MM-DD') AS shown_date, title, body, link_url, link_label, image_path, published, updated_at`,
      [id, fields.tag, fields.shown_date, fields.title, fields.body, fields.link_url, fields.link_label, fields.published, imagePath, imagePath ? 'image/jpeg' : null, req.user.id],
    )).rows[0]
    await audit(req, 'slide_added', 'site_slide', id, { title: fields.title })
    res.status(201).json({ slide: slideOut(row) })
  }))

  app.patch('/api/content/slides/:slideId', ...editor, pictureUpload.single('image'), asyncHandler(async (req, res) => {
    const current = (await query(`${SLIDES} WHERE id = $1`, [req.params.slideId])).rows[0]
    if (!current) throw new HttpError(404, 'This slide no longer exists.')
    const fields = slideFields(req.body ?? {}, current)
    let imagePath = current.image_path
    if (req.file) imagePath = await saveSlideImage(current.id, req.file)
    else if (flag(req.body?.removeImage, false)) imagePath = null
    const row = (await query(
      `UPDATE site_slides SET tag = $2, shown_date = $3, title = $4, body = $5, link_url = $6, link_label = $7, published = $8, image_path = $9,
         image_type = CASE WHEN $9::text IS NULL THEN NULL ELSE 'image/jpeg' END, updated_at = now()
       WHERE id = $1
       RETURNING id, position, tag, to_char(shown_date, 'YYYY-MM-DD') AS shown_date, title, body, link_url, link_label, image_path, published, updated_at`,
      [current.id, fields.tag, fields.shown_date, fields.title, fields.body, fields.link_url, fields.link_label, fields.published, imagePath],
    )).rows[0]
    if (current.image_path && current.image_path !== imagePath) await removeUpload(current.image_path).catch(() => {})
    await audit(req, 'slide_changed', 'site_slide', current.id, { title: fields.title })
    res.json({ slide: slideOut(row) })
  }))

  app.put('/api/content/slides/order', ...editor, asyncHandler(async (req, res) => {
    const ids = req.body?.ids
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !UUID.test(id))) throw new HttpError(400, 'Send the slides in their new order.')
    const known = (await query('SELECT id FROM site_slides')).rows.map((r) => r.id)
    if (ids.length !== known.length || !known.every((id) => ids.includes(id))) throw new HttpError(409, 'The slides changed meanwhile. Reload the page and try again.')
    await query('UPDATE site_slides s SET position = o.n, updated_at = now() FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n) WHERE s.id = o.id', [ids])
    await audit(req, 'slides_reordered', 'site_slide', null)
    res.json({ slides: (await query(`${SLIDES} ORDER BY position, created_at`)).rows.map(slideOut) })
  }))

  app.delete('/api/content/slides/:slideId', ...editor, asyncHandler(async (req, res) => {
    const row = (await query('DELETE FROM site_slides WHERE id = $1 RETURNING id, title, image_path', [req.params.slideId])).rows[0]
    if (!row) throw new HttpError(404, 'This slide no longer exists.')
    if (row.image_path) await removeUpload(row.image_path).catch(() => {})
    await audit(req, 'slide_removed', 'site_slide', row.id, { title: row.title })
    res.status(204).end()
  }))

  /* Gallery --------------------------------------------------------- */

  app.get('/api/content/gallery', ...editor, asyncHandler(async (_req, res) => {
    const rows = (await query(`${ITEMS} ORDER BY taken_on DESC, created_at DESC`)).rows
    res.json({ items: rows.map(itemOut), tags: GALLERY_TAGS, albums: GALLERY_ALBUMS })
  }))

  app.post('/api/content/gallery/photos', ...editor, pictureUpload.fields([{ name: 'photo', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]), asyncHandler(async (req, res) => {
    const photo = req.files?.photo?.[0]
    const thumb = req.files?.thumb?.[0]
    if (!photo || !thumb) throw new HttpError(400, 'Choose a photo to upload.')
    const body = req.body ?? {}
    const takenOn = cleanTakenOn(body.takenOn)
    const caption = text(body, 'caption', 'Caption', 200, { required: true })
    const credit = text(body, 'credit', 'Photo by', 120)
    const tags = cleanTags(body.tags)
    const albums = cleanAlbums(body.albums)
    const size = checkPicture(photo, { label: 'Photo' })
    checkPicture(thumb, { label: 'Small copy', min: 200, max: THUMB_EDGE })
    const id = crypto.randomUUID()
    const imagePath = await saveUpload(`site/gallery/${id}.jpg`, photo)
    const thumbPath = await saveUpload(`site/gallery/${id}-thumb.jpg`, thumb)
    const row = (await query(
      `INSERT INTO gallery_items (id, kind, taken_on, caption, tags, credit, image_path, thumb_path, width, height, size_bytes, published, created_by, albums)
       VALUES ($1, 'photo', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id, kind, to_char(taken_on, 'YYYY-MM-DD') AS taken_on, caption, tags, albums, credit, image_path, thumb_path, width, height, video_id, published, created_at, updated_at`,
      [id, takenOn, caption, tags, credit, imagePath, thumbPath, size.width, size.height, photo.size, flag(body.published, true), req.user.id, albums],
    )).rows[0]
    await audit(req, 'gallery_photo_added', 'gallery_item', id, { caption })
    res.status(201).json({ item: itemOut(row) })
  }))

  app.post('/api/content/gallery/videos', ...editor, asyncHandler(async (req, res) => {
    const body = req.body ?? {}
    const videoId = youtubeId(body.url)
    if (!videoId) throw new HttpError(400, 'Video: paste the YouTube address, such as https://www.youtube.com/watch?v=… or https://youtu.be/….')
    const takenOn = cleanTakenOn(body.takenOn)
    const caption = text(body, 'caption', 'Caption', 200, { required: true })
    const credit = text(body, 'credit', 'Video by', 120)
    const tags = cleanTags(body.tags)
    const albums = cleanAlbums(body.albums)
    const id = crypto.randomUUID()
    const row = (await query(
      `INSERT INTO gallery_items (id, kind, taken_on, caption, tags, credit, video_id, published, created_by, albums)
       VALUES ($1, 'video', $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, kind, to_char(taken_on, 'YYYY-MM-DD') AS taken_on, caption, tags, albums, credit, image_path, thumb_path, width, height, video_id, published, created_at, updated_at`,
      [id, takenOn, caption, tags, credit, videoId, flag(body.published, true), req.user.id, albums],
    )).rows[0]
    await audit(req, 'gallery_video_added', 'gallery_item', id, { caption })
    res.status(201).json({ item: itemOut(row) })
  }))

  app.patch('/api/content/gallery/:itemId', ...editor, asyncHandler(async (req, res) => {
    const current = (await query(`${ITEMS} WHERE id = $1`, [req.params.itemId])).rows[0]
    if (!current) throw new HttpError(404, 'This photo or video no longer exists.')
    const body = req.body ?? {}
    const row = (await query(
      `UPDATE gallery_items SET taken_on = $2, caption = $3, tags = $4, credit = $5, published = $6, albums = $7, updated_at = now() WHERE id = $1
       RETURNING id, kind, to_char(taken_on, 'YYYY-MM-DD') AS taken_on, caption, tags, albums, credit, image_path, thumb_path, width, height, video_id, published, created_at, updated_at`,
      [current.id,
        'takenOn' in body ? cleanTakenOn(body.takenOn) : current.taken_on,
        'caption' in body ? text(body, 'caption', 'Caption', 200, { required: true }) : current.caption,
        'tags' in body ? cleanTags(body.tags) : current.tags,
        'credit' in body ? text(body, 'credit', 'Photo by', 120) : current.credit,
        flag(body.published, current.published),
        'albums' in body ? cleanAlbums(body.albums) : current.albums],
    )).rows[0]
    await audit(req, 'gallery_item_changed', 'gallery_item', current.id, { caption: row.caption })
    res.json({ item: itemOut(row) })
  }))

  app.delete('/api/content/gallery/:itemId', ...editor, asyncHandler(async (req, res) => {
    const row = (await query('DELETE FROM gallery_items WHERE id = $1 RETURNING id, caption, image_path, thumb_path', [req.params.itemId])).rows[0]
    if (!row) throw new HttpError(404, 'This photo or video no longer exists.')
    for (const stored of [row.image_path, row.thumb_path]) if (stored) await removeUpload(stored).catch(() => {})
    await audit(req, 'gallery_item_removed', 'gallery_item', row.id, { caption: row.caption })
    res.status(204).end()
  }))
}
