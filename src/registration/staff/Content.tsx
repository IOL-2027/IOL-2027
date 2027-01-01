// The website's own content, kept by content editors (meeting of 1 Dec 2026): the homepage slides, as many as the
// editors want, each with or without a picture; and the gallery, photos and YouTube videos with a date, tags and albums.
import { useEffect, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, ImagePlus, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { api } from '../api'
import { albumName, dayAlbums, galleryAlbums, venueAlbums, type GalleryAlbum } from '../../galleryAlbums'
import { Done, Note, Panel, Problem, day, errorText, useLoad } from './common'

/* ------------------------------------------------------------------ */
/* Pictures: made ready in the browser                                 */
/* ------------------------------------------------------------------ */

// The rules the editors see, and the API checks again.
const MAX_ORIGINAL_MB = 40
const MIN_EDGE = 1000
const MAX_EDGE = 2560
const THUMB_EDGE = 900

type Prepared = { full: Blob; thumb: Blob; width: number; height: number }

async function decode(file: File): Promise<ImageBitmap> {
  let blob: Blob = file
  if (/\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/.test(file.type)) {
    const { default: heic2any } = await import('heic2any')
    const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 })
    blob = Array.isArray(converted) ? converted[0] : converted
  }
  // Turned the way the camera recorded it, as phones store many photos on their side.
  return createImageBitmap(blob, { imageOrientation: 'from-image' })
}

function scaled(image: ImageBitmap, edge: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const ratio = Math.min(1, edge / Math.max(image.width, image.height))
  const width = Math.round(image.width * ratio)
  const height = Math.round(image.height * ratio)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff' // a transparent PNG gets a white background, not black
  context.fillRect(0, 0, width, height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve({ blob, width, height }) : reject(new Error('encode'))), 'image/jpeg', quality))
}

/** A photo at most 2560 pixels on its long side and a small copy for the grid, both JPG, never cropped. */
export async function preparePicture(file: File): Promise<Prepared> {
  if (!/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name) && !/image\/(jpeg|png|webp|hei[cf])/.test(file.type)) throw new Error(`“${file.name}” is not a JPG, PNG, WEBP or HEIC photo.`)
  if (file.size > MAX_ORIGINAL_MB * 1024 * 1024) throw new Error(`“${file.name}” is larger than ${MAX_ORIGINAL_MB} MB.`)
  let image: ImageBitmap
  try { image = await decode(file) } catch { throw new Error(`“${file.name}” could not be opened. Save it again as a JPG and try once more.`) }
  if (Math.max(image.width, image.height) < MIN_EDGE) throw new Error(`“${file.name}” is too small (${image.width} × ${image.height} pixels). Use a photo at least ${MIN_EDGE} pixels on the long side.`)
  const full = await scaled(image, MAX_EDGE, 0.86)
  const thumb = await scaled(image, THUMB_EDGE, 0.8)
  image.close()
  return { full: full.blob, thumb: thumb.blob, width: full.width, height: full.height }
}

const pictureRules = `JPG, PNG, WEBP or HEIC, up to ${MAX_ORIGINAL_MB} MB, at least ${MIN_EDGE} pixels on the long side. Large photos are reduced to ${MAX_EDGE} pixels on the long side and saved as JPG. Nothing is cropped.`
const pictureTypes = '.jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif'
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })

/* ------------------------------------------------------------------ */
/* Homepage slides                                                     */
/* ------------------------------------------------------------------ */

type Slide = { id: string; position: number; tag: string | null; shownDate: string | null; title: string; body: string | null; linkUrl: string | null; linkLabel: string | null; published: boolean; imageUrl: string | null }

function SlideForm({ slide, onDone, onCancel }: { slide?: Slide; onDone: (message: string) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null)
  const [removeImage, setRemoveImage] = useState(false)
  const id = slide?.id ?? 'new'
  const currentImage = !removeImage && (picture?.url ?? slide?.imageUrl)

  const choose = async (file: File | undefined) => {
    setError('')
    if (!file) return
    try {
      const ready = await preparePicture(file)
      setPicture({ blob: ready.full, url: URL.createObjectURL(ready.full) })
      setRemoveImage(false)
    } catch (e) { setError(e instanceof Error ? e.message : 'The picture could not be used.') }
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const form = new FormData()
    for (const key of ['tag', 'shownDate', 'title', 'body', 'linkUrl', 'linkLabel']) form.set(key, String(data.get(key) ?? ''))
    form.set('published', data.get('published') ? 'true' : 'false')
    if (picture) form.set('image', picture.blob, 'slide.jpg')
    else if (removeImage) form.set('removeImage', 'true')
    setBusy(true)
    setError('')
    try {
      await api(slide ? `/api/content/slides/${slide.id}` : '/api/content/slides', { method: slide ? 'PATCH' : 'POST', form })
      onDone(slide ? 'Slide saved.' : 'Slide added.')
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  return (
    <form className="reg-staff-form" onSubmit={save} noValidate aria-label={slide ? `Change the slide “${slide.title}”` : 'Add a slide'}>
      <div className="reg-grid">
        <div className="reg-field">
          <label htmlFor={`slide-${id}-title`}>Heading</label>
          <input id={`slide-${id}-title`} name="title" className="reg-control" required maxLength={120} defaultValue={slide?.title ?? ''} />
        </div>
        <div className="reg-field">
          <label htmlFor={`slide-${id}-tag`}>Label<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id={`slide-${id}-tag-hint`}>A word or two above the heading, such as Registration or News.</p>
          <input id={`slide-${id}-tag`} name="tag" className="reg-control" maxLength={40} defaultValue={slide?.tag ?? ''} aria-describedby={`slide-${id}-tag-hint`} />
        </div>
        <div className="reg-field">
          <label htmlFor={`slide-${id}-date`}>Date<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id={`slide-${id}-date-hint`}>Shown beside the label, such as the day something opens.</p>
          <input id={`slide-${id}-date`} name="shownDate" type="date" className="reg-control" defaultValue={slide?.shownDate ?? ''} aria-describedby={`slide-${id}-date-hint`} />
        </div>
        <div className="reg-field">
          <label htmlFor={`slide-${id}-body`}>Text<span className="reg-optional"> (optional)</span></label>
          <textarea id={`slide-${id}-body`} name="body" className="reg-control" rows={3} maxLength={400} defaultValue={slide?.body ?? ''} />
        </div>
        <div className="reg-field">
          <label htmlFor={`slide-${id}-link`}>Link<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id={`slide-${id}-link-hint`}>A page on this site, such as /registration, or a full address starting with https://.</p>
          <input id={`slide-${id}-link`} name="linkUrl" className="reg-control" maxLength={500} defaultValue={slide?.linkUrl ?? ''} aria-describedby={`slide-${id}-link-hint`} />
        </div>
        <div className="reg-field">
          <label htmlFor={`slide-${id}-label`}>Link text<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id={`slide-${id}-label-hint`}>Without one, the link says “Read more”.</p>
          <input id={`slide-${id}-label`} name="linkLabel" className="reg-control" maxLength={40} defaultValue={slide?.linkLabel ?? ''} aria-describedby={`slide-${id}-label-hint`} />
        </div>
      </div>
      <div className="reg-field reg-content-picture">
        <p className="reg-label" id={`slide-${id}-picture-label`}>Picture<span className="reg-optional"> (optional)</span></p>
        <p className="reg-hint">Without one, the slide shows the IOL 2027 artwork. {pictureRules}</p>
        <div className="reg-content-picture-row">
          <img src={currentImage || '/assets/iol-social.jpg'} alt={currentImage ? 'The slide’s picture' : 'The IOL 2027 artwork, shown when a slide has no picture'} />
          <div className="reg-content-picture-actions">
            <label className="reg-btn reg-btn-secondary reg-btn-small">
              <ImagePlus size={16} aria-hidden="true" />{currentImage ? 'Choose another picture' : 'Choose a picture'}
              <input type="file" accept={pictureTypes} className="reg-visually-hidden" aria-labelledby={`slide-${id}-picture-label`} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            {currentImage && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => { setPicture(null); setRemoveImage(true) }}>Use the IOL 2027 artwork</button>}
          </div>
        </div>
      </div>
      <label className="reg-check reg-content-show"><input type="checkbox" name="published" defaultChecked={slide?.published ?? true} /><span>Show on the website</span></label>
      <Problem message={error} />
      <div className="reg-staff-form-actions">
        <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Saving…' : slide ? 'Save slide' : 'Add slide'}</button>
        <button type="button" className="reg-btn reg-btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

export function SlidesPanel() {
  const { data, error, reload } = useLoad<{ slides: Slide[] }>('/api/content/slides')
  const [editing, setEditing] = useState<string | null>(null)
  const [done, setDone] = useState('')
  const [problem, setProblem] = useState('')
  const slides = data?.slides ?? []
  const shown = slides.filter((s) => s.published).length

  const act = async (work: () => Promise<unknown>, message: string) => {
    setProblem('')
    setDone('')
    try { await work(); setDone(message); reload() } catch (e) { setProblem(errorText(e)) }
  }
  const move = (index: number, by: number) => {
    const ids = slides.map((s) => s.id)
    ;[ids[index], ids[index + by]] = [ids[index + by], ids[index]]
    return act(() => api('/api/content/slides/order', { method: 'PUT', body: { ids } }), 'Order saved.')
  }
  const finish = (message: string) => { setEditing(null); setDone(message); reload() }

  return (
    <Panel id="slides" title="Homepage slides" intro="The slides at the top of the homepage, in this order. Add as many as you need; each can have a picture or not. Changes reach the website within a minute."
      actions={editing !== 'new' && <button type="button" className="reg-btn reg-btn-primary" onClick={() => { setEditing('new'); setDone('') }}><Plus size={17} aria-hidden="true" />Add a slide</button>}>
      <Problem message={error || problem} />
      <Done message={done} />
      {editing === 'new' && <SlideForm onDone={finish} onCancel={() => setEditing(null)} />}
      {data && <p className="reg-hint">{slides.length ? `${slides.length} ${slides.length === 1 ? 'slide' : 'slides'}, ${shown} shown on the website.` : 'No slides yet: the homepage shows none until you add one.'}</p>}
      <ol className="reg-content-slides">
        {slides.map((slide, index) => (
          <li key={slide.id} className={slide.published ? undefined : 'is-hidden'}>
            {editing === slide.id ? <SlideForm slide={slide} onDone={finish} onCancel={() => setEditing(null)} /> : <>
              <img src={slide.imageUrl ?? '/assets/iol-social.jpg'} alt="" />
              <div className="reg-content-slide-text">
                <p className="reg-content-meta">{index + 1}. {[slide.tag, slide.shownDate && day(slide.shownDate)].filter(Boolean).join(' · ') || 'No label'}{!slide.published && <span className="reg-chip is-later">Hidden</span>}</p>
                <h3>{slide.title}</h3>
                {slide.body && <p>{slide.body}</p>}
                {slide.linkUrl && <p className="reg-content-link">Link: {slide.linkLabel || 'Read more'} → {slide.linkUrl}</p>}
              </div>
              <div className="reg-content-actions">
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => { setEditing(slide.id); setDone('') }}><Pencil size={15} aria-hidden="true" />Change</button>
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={index === 0} onClick={() => void move(index, -1)} aria-label={`Up: move “${slide.title}”`}><ArrowUp size={15} aria-hidden="true" />Up</button>
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={index === slides.length - 1} onClick={() => void move(index, 1)} aria-label={`Down: move “${slide.title}”`}><ArrowDown size={15} aria-hidden="true" />Down</button>
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => void act(() => { const form = new FormData(); form.set('published', String(!slide.published)); return api(`/api/content/slides/${slide.id}`, { method: 'PATCH', form }) }, slide.published ? 'Slide hidden.' : 'Slide shown.')}>
                  {slide.published ? <><EyeOff size={15} aria-hidden="true" />Hide</> : <><Eye size={15} aria-hidden="true" />Show</>}
                </button>
                <button type="button" className="reg-btn reg-btn-danger reg-btn-small" onClick={() => { if (window.confirm(`Remove the slide “${slide.title}”? This cannot be undone.`)) void act(() => api(`/api/content/slides/${slide.id}`, { method: 'DELETE' }), 'Slide removed.') }}><Trash2 size={15} aria-hidden="true" />Remove</button>
              </div>
            </>}
          </li>
        ))}
      </ol>
    </Panel>
  )
}

/* ------------------------------------------------------------------ */
/* Gallery                                                             */
/* ------------------------------------------------------------------ */

type Item = { id: string; kind: 'photo' | 'video'; takenOn: string; caption: string; tags: string[]; albums: string[]; credit: string | null; published: boolean; thumbUrl: string; imageUrl: string | null; videoId: string | null; width: number | null; height: number | null }
const tagNames: Record<string, string> = { activities: 'Activities', competition: 'Competition', students: 'Students' }

function TagChecks({ id, selected }: { id: string; selected?: string[] }) {
  return (
    <fieldset className="reg-field reg-content-tags">
      <legend className="reg-label">Tags<span className="reg-optional"> (optional)</span></legend>
      <p className="reg-hint">The gallery page can show one tag at a time.</p>
      <div className="reg-checks">{Object.entries(tagNames).map(([tag, name]) => (
        <label key={tag} className="reg-check"><input type="checkbox" name="tags" value={tag} id={`${id}-${tag}`} defaultChecked={selected?.includes(tag)} /><span>{name}</span></label>
      ))}</div>
    </fieldset>
  )
}

// The Gallery page's albums: the days of the Olympiad and the venues. An item can be in several.
function AlbumChecks({ id, selected, onChange }: { id: string; selected: string[]; onChange: (albums: string[]) => void }) {
  const group = (legend: string, albums: GalleryAlbum[]) => (
    <fieldset className="reg-content-album-group">
      <legend>{legend}</legend>
      <div className="reg-checks">{albums.map((album) => (
        <label key={album.id} className="reg-check"><input type="checkbox" name="albums" value={album.id} id={`${id}-${album.id}`} checked={selected.includes(album.id)}
          onChange={(e) => onChange(e.target.checked ? [...selected, album.id] : selected.filter((other) => other !== album.id))} /><span>{album.name}</span></label>
      ))}</div>
    </fieldset>
  )
  return (
    <fieldset className="reg-field reg-content-tags reg-content-albums">
      <legend className="reg-label">Albums<span className="reg-optional"> (optional)</span></legend>
      <p className="reg-hint">Where it appears on the Gallery page. It can be in more than one. With none, it shows under “From the organisers”, by date.</p>
      {group('Days of the Olympiad, 21–28 July 2027', dayAlbums)}
      {group('Venues', venueAlbums)}
    </fieldset>
  )
}

function AddToGallery({ onDone }: { onDone: (message: string) => void }) {
  const [kind, setKind] = useState<'photo' | 'video'>('photo')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [albums, setAlbums] = useState<string[]>([])
  // Until the editor picks albums, a date in the Olympiad week ticks that day's album.
  const [albumsChosen, setAlbumsChosen] = useState(false)
  const pickDate = (date: string) => { if (!albumsChosen) setAlbums(dayAlbums.filter((album) => album.date === date).map((album) => album.id)) }
  const clear = (formElement: HTMLFormElement) => { formElement.reset(); setAlbums([]); setAlbumsChosen(false) }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const data = new FormData(formElement)
    const shared = { takenOn: String(data.get('takenOn') ?? ''), caption: String(data.get('caption') ?? ''), credit: String(data.get('credit') ?? ''), tags: data.getAll('tags').map(String), albums }
    setError('')
    if (kind === 'video') {
      setBusy('Adding…')
      try {
        await api('/api/content/gallery/videos', { method: 'POST', body: { ...shared, url: String(data.get('url') ?? '') } })
        clear(formElement)
        onDone('Video added.')
      } catch (e) { setError(errorText(e)) } finally { setBusy('') }
      return
    }
    if (!files.length) { setError('Choose one or more photos.'); return }
    const failed: string[] = []
    let added = 0
    for (const [index, file] of files.entries()) {
      setBusy(`Uploading ${index + 1} of ${files.length}…`)
      try {
        const ready = await preparePicture(file)
        const form = new FormData()
        for (const [key, value] of Object.entries(shared)) form.set(key, Array.isArray(value) ? value.join(',') : value)
        form.set('photo', ready.full, 'photo.jpg')
        form.set('thumb', ready.thumb, 'thumb.jpg')
        await api('/api/content/gallery/photos', { method: 'POST', form })
        added += 1
      } catch (e) {
        failed.push(e instanceof Error ? e.message : `“${file.name}” could not be uploaded.`)
        // A problem with the form itself (no date, no caption) is the same for every photo: stop at the first.
        if (!(e instanceof Error) || /^(Date|Caption|Tags|Albums|Photo by):/.test(e.message)) break
      }
    }
    setBusy('')
    if (added) { setFiles([]); clear(formElement); onDone(`${added} ${added === 1 ? 'photo' : 'photos'} added.`) }
    if (failed.length) setError(failed.join(' '))
  }

  return (
    <form className="reg-staff-form" onSubmit={submit} noValidate aria-label="Add to the gallery">
      <fieldset className="reg-field">
        <legend className="reg-label">Add</legend>
        <div className="reg-checks">
          <label className="reg-check"><input type="radio" name="kind" checked={kind === 'photo'} onChange={() => setKind('photo')} /><span>Photos</span></label>
          <label className="reg-check"><input type="radio" name="kind" checked={kind === 'video'} onChange={() => setKind('video')} /><span>A YouTube video</span></label>
        </div>
      </fieldset>
      <div className="reg-grid">
        {kind === 'photo'
          ? <div className="reg-field">
            <label htmlFor="gallery-files">Photos</label>
            <p className="reg-hint" id="gallery-files-hint">Choose one or several. {pictureRules}</p>
            <input id="gallery-files" type="file" multiple accept={pictureTypes} className="reg-control" aria-describedby="gallery-files-hint" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
            {files.length > 1 && <p className="reg-hint">{files.length} photos chosen. They get the same date, caption, tags, albums and credit; change any of them afterwards.</p>}
          </div>
          : <div className="reg-field">
            <label htmlFor="gallery-url">YouTube address</label>
            <p className="reg-hint" id="gallery-url-hint">Upload the video to YouTube first (public or unlisted), then paste its address here. Long videos are fine.</p>
            <input id="gallery-url" name="url" className="reg-control" inputMode="url" placeholder="https://youtu.be/…" aria-describedby="gallery-url-hint" />
          </div>}
        <div className="reg-field">
          <label htmlFor="gallery-date">Date taken</label>
          <input id="gallery-date" name="takenOn" type="date" className="reg-control" max={today()} required onChange={(e) => pickDate(e.target.value)} />
        </div>
        <div className="reg-field">
          <label htmlFor="gallery-caption">Caption</label>
          <p className="reg-hint" id="gallery-caption-hint">What it shows, in a sentence. Screen readers read it too.</p>
          <input id="gallery-caption" name="caption" className="reg-control" maxLength={200} required aria-describedby="gallery-caption-hint" />
        </div>
        <div className="reg-field">
          <label htmlFor="gallery-credit">{kind === 'photo' ? 'Photo by' : 'Video by'}<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id="gallery-credit-hint">Without a name, the credit is IOL 2027.</p>
          <input id="gallery-credit" name="credit" className="reg-control" maxLength={120} aria-describedby="gallery-credit-hint" />
        </div>
      </div>
      <TagChecks id="gallery-new" />
      <AlbumChecks id="gallery-new-album" selected={albums} onChange={(next) => { setAlbums(next); setAlbumsChosen(true) }} />
      <Problem message={error} />
      <div className="reg-staff-form-actions">
        <button type="submit" className="reg-btn reg-btn-primary" disabled={Boolean(busy)}>{busy || (kind === 'photo' ? 'Upload photos' : 'Add video')}</button>
        {busy && <span className="reg-hint" role="status">{busy}</span>}
      </div>
    </form>
  )
}

function ItemEditor({ item, onDone, onCancel }: { item: Item; onDone: (message: string, saved: Item) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [albums, setAlbums] = useState(item.albums)
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const { item: saved } = await api<{ item: Item }>(`/api/content/gallery/${item.id}`, { method: 'PATCH', body: { takenOn: data.get('takenOn'), caption: data.get('caption'), credit: data.get('credit'), tags: data.getAll('tags'), albums } })
      onDone('Saved.', saved)
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <form className="reg-content-item-edit" onSubmit={save} noValidate aria-label={`Change “${item.caption}”`}>
      <div className="reg-field"><label htmlFor={`item-${item.id}-caption`}>Caption</label><input id={`item-${item.id}-caption`} name="caption" className="reg-control" maxLength={200} defaultValue={item.caption} /></div>
      <div className="reg-field"><label htmlFor={`item-${item.id}-date`}>Date taken</label><input id={`item-${item.id}-date`} name="takenOn" type="date" max={today()} className="reg-control" defaultValue={item.takenOn} /></div>
      <div className="reg-field"><label htmlFor={`item-${item.id}-credit`}>{item.kind === 'photo' ? 'Photo by' : 'Video by'}</label><input id={`item-${item.id}-credit`} name="credit" className="reg-control" maxLength={120} defaultValue={item.credit ?? ''} /></div>
      <TagChecks id={`item-${item.id}`} selected={item.tags} />
      <AlbumChecks id={`item-${item.id}-album`} selected={albums} onChange={setAlbums} />
      <Problem message={error} />
      <div className="reg-staff-form-actions">
        <button type="submit" className="reg-btn reg-btn-primary reg-btn-small" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

export function GalleryPanel() {
  const { data, error, reload } = useLoad<{ items: Item[] }>('/api/content/gallery')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [filter, setFilter] = useState('all')
  const [album, setAlbum] = useState('all')
  const [done, setDone] = useState('')
  const [problem, setProblem] = useState('')
  // A saved change shows at once, before the list has been read again.
  const [saved, setSaved] = useState<Record<string, Item>>({})
  useEffect(() => setSaved({}), [data])
  const inAlbum = (item: Item, id: string) => id === 'all' || (id === 'none' ? !item.albums.length : item.albums.includes(id))
  const all = (data?.items ?? []).map((item) => saved[item.id] ?? item)
  const items = all.filter((item) => (filter === 'all' || item.tags.includes(filter)) && inAlbum(item, album))

  const act = async (work: () => Promise<unknown>, message: string) => {
    setProblem('')
    setDone('')
    try { await work(); setDone(message); reload() } catch (e) { setProblem(errorText(e)) }
  }
  const finish = (message: string, item: Item) => { setSaved((current) => ({ ...current, [item.id]: item })); setEditing(null); setDone(message); reload() }

  return (
    <Panel id="gallery" title="Gallery" intro="Photos and videos for the website’s Gallery page, newest first. Each has the day it was taken, its tags and the albums it appears in. Changes reach the website within a minute."
      actions={!adding && <button type="button" className="reg-btn reg-btn-primary" onClick={() => { setAdding(true); setDone('') }}><Plus size={17} aria-hidden="true" />Add photos or a video</button>}>
      <Problem message={error || problem} />
      <Done message={done} />
      {adding && <>
        <AddToGallery onDone={(message) => { setDone(message); reload() }} />
        <p><button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => setAdding(false)}>Close the form</button></p>
      </>}
      {data && !data.items.length && <Note>Nothing in the gallery yet. Until there is, the Gallery page shows the venues only.</Note>}
      {data && data.items.length > 0 && (
        <div className="reg-checks reg-content-filter" role="group" aria-label="Show">
          {[['all', 'All'], ...Object.entries(tagNames)].map(([tag, name]) => (
            <label key={tag} className="reg-check"><input type="radio" name="gallery-filter" checked={filter === tag} onChange={() => setFilter(tag)} /><span>{name} ({tag === 'all' ? data.items.length : all.filter((i) => i.tags.includes(tag)).length})</span></label>
          ))}
        </div>
      )}
      {data && data.items.length > 0 && (
        <div className="reg-field reg-content-album-filter">
          <label htmlFor="gallery-album-filter">Album</label>
          <select id="gallery-album-filter" className="reg-control" value={album} onChange={(e) => setAlbum(e.target.value)}>
            {[{ id: 'all', name: 'All albums' }, { id: 'none', name: 'Not in an album (From the organisers)' }, ...galleryAlbums].map((option) => (
              <option key={option.id} value={option.id}>{option.name} ({all.filter((item) => inAlbum(item, option.id)).length})</option>
            ))}
          </select>
        </div>
      )}
      {data && data.items.length > 0 && !items.length && <Note>Nothing matches. Choose another tag or album.</Note>}
      <ul className="reg-content-items">
        {items.map((item) => (
          <li key={item.id} className={item.published ? undefined : 'is-hidden'}>
            <a className="reg-content-thumb" href={item.kind === 'photo' ? item.imageUrl! : `https://www.youtube.com/watch?v=${item.videoId}`} target="_blank" rel="noreferrer" aria-label={`Open “${item.caption}” in a new tab`}>
              <img src={item.thumbUrl} alt="" loading="lazy" />{item.kind === 'video' && <span className="reg-content-play"><Play size={18} aria-hidden="true" /></span>}
            </a>
            {editing === item.id ? <ItemEditor item={item} onDone={finish} onCancel={() => setEditing(null)} /> : <>
              <p className="reg-content-meta">{day(item.takenOn)} · {item.kind === 'photo' ? `Photo${item.width ? `, ${item.width} × ${item.height}` : ''}` : 'YouTube video'}{!item.published && <span className="reg-chip is-later">Hidden</span>}</p>
              <p className="reg-content-caption">{item.caption}</p>
              <p className="reg-content-meta">{item.tags.length ? item.tags.map((t) => tagNames[t] ?? t).join(', ') : 'No tags'} · {item.credit || 'IOL 2027'}</p>
              <p className="reg-content-meta">{item.albums.length ? `Albums: ${item.albums.map(albumName).join(', ')}` : 'No album: shown under From the organisers'}</p>
              <div className="reg-content-actions">
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => { setEditing(item.id); setDone('') }}><Pencil size={15} aria-hidden="true" />Change</button>
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => void act(() => api(`/api/content/gallery/${item.id}`, { method: 'PATCH', body: { published: !item.published } }), item.published ? 'Hidden from the website.' : 'Shown on the website.')}>
                  {item.published ? <><EyeOff size={15} aria-hidden="true" />Hide</> : <><Eye size={15} aria-hidden="true" />Show</>}
                </button>
                <button type="button" className="reg-btn reg-btn-danger reg-btn-small" onClick={() => { if (window.confirm(`Remove “${item.caption}” from the gallery? This cannot be undone.`)) void act(() => api(`/api/content/gallery/${item.id}`, { method: 'DELETE' }), 'Removed.') }}><Trash2 size={15} aria-hidden="true" />Remove</button>
              </div>
            </>}
          </li>
        ))}
      </ul>
    </Panel>
  )
}
