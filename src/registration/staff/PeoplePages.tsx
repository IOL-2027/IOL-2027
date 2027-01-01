// The website's Jury and Volunteers pages, kept in the back office (1 Jan 2027): who is shown, in what order, and the
// page's own text. Someone who registered in the portal is added with one button: the form opens with their name and
// photo already in it. Only people whose consent form says yes can be added, and they are shown only while it does.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Download, ExternalLink, Eye, EyeOff, Pencil, Plus, Trash2, UserPlus } from 'lucide-react'
import { initials, PageProse, peoplePages, type PageSection, type PageText, type PeoplePageId } from '../../peoplePages'
import { api } from '../api'
import { PhotoField } from '../PhotoField'
import { Done, Note, Panel, Problem, errorText, useLoad } from './common'

type Entry = {
  id: string; name: string; role: string | null; country: string | null; about: string | null; published: boolean
  /** On the website now. For someone who is not hidden, blockedBy says why they are not. */
  shown: boolean; blockedBy: 'no_consent' | 'not_answered' | 'registration_gone' | null
  memberId: string | null; newerPhoto: boolean; photoUrl: string | null
}
type Ready = { memberId: string; name: string; photoId: string }
type PageData = { people: Entry[]; text: PageText | null; ready: Ready[]; waiting: { total: number; declined: number; noAnswer: number; noPhoto: number } }

/** Whom the editor opens for, from the Jury or Volunteers list: someone to add, or someone on the page already. */
export type PagePerson = { memberId?: string; personId?: string }

const base = (page: PeoplePageId) => `/api/content/people/${page}`
/** The photo someone uploaded in the portal. With ?download=1 it is saved as a file named after them. */
export const registeredPhoto = (page: PeoplePageId, memberId: string) => `${base(page)}/registered/${memberId}/photo`
/** The role someone from a registration starts with; staff can change it. */
const firstRole: Record<PeoplePageId, string> = { jury: 'Jury member', volunteers: '' }

const notShown = {
  no_consent: 'Not on the website: they did not consent on the consent form.',
  not_answered: 'Not on the website: they have not answered the consent form.',
  registration_gone: 'Not on the website: their registration was removed or cancelled.',
}

/** Someone's photo in a list, or their initials. Their name is beside it. */
export function PersonPhoto({ src, name }: { src: string | null; name: string }) {
  return src ? <img className="reg-person-photo" src={src} alt="" loading="lazy" /> : <span className="reg-person-photo" aria-hidden="true">{initials(name)}</span>
}

/* ------------------------------------------------------------------ */
/* One person                                                          */
/* ------------------------------------------------------------------ */

type PhotoChoice = { from: 'as-is' | 'registration' | 'none' } | { from: 'file'; blob: Blob; url: string }

/** `entry`: someone on the page. `ready`: someone who registered, to be added. Neither: someone to type in. */
function PersonForm({ page, entry, ready, people, onDone, onCancel }: {
  page: PeoplePageId; entry?: Entry; ready?: Ready; people: Entry[]; onDone: (message: string) => void; onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState<PhotoChoice>({ from: 'as-is' })
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { form.current?.querySelector('input')?.focus({ preventScroll: true }); form.current?.scrollIntoView({ block: 'nearest' }) }, [])
  // A chosen photo's temporary address is released once it is replaced or the form closes.
  useEffect(() => () => { if (photo.from === 'file') URL.revokeObjectURL(photo.url) }, [photo])

  const { title, one } = peoplePages[page]
  const memberId = ready?.memberId ?? (entry && !entry.blockedBy ? entry.memberId : null)
  const portalPhoto = memberId ? registeredPhoto(page, memberId) : null
  const shownPhoto = photo.from === 'file' ? photo.url : photo.from === 'none' ? null : photo.from === 'registration' || !entry ? portalPhoto : entry.photoUrl
  const others = people.filter((other) => other !== entry)
  const place = entry ? people.indexOf(entry) + 1 : others.length + 1
  const id = entry?.id ?? 'new'

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const body = new FormData()
    for (const key of ['name', 'role', 'country', 'about']) body.set(key, String(data.get(key) ?? ''))
    body.set('published', data.get('published') ? 'true' : 'false')
    if (Number(data.get('place')) !== place) body.set('place', String(data.get('place')))
    if (ready) body.set('memberId', ready.memberId)
    if (photo.from === 'file') body.set('photo', photo.blob, 'photo.jpg')
    else if (entry && photo.from !== 'as-is') body.set('photo', photo.from)
    setBusy(true)
    setError('')
    try {
      await api(entry ? `${base(page)}/${entry.id}` : base(page), { method: entry ? 'PATCH' : 'POST', form: body })
      const name = String(data.get('name') ?? '').trim()
      onDone(entry ? `${name}: saved.` : data.get('published') ? `${name} is on the ${title} page.` : `${name} is added, and hidden for now.`)
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  return (
    <form className="reg-staff-form" ref={form} onSubmit={save} noValidate aria-label={entry ? `Change ${entry.name}` : ready ? `Add ${ready.name}` : 'Add a person'}>
      {!entry && <p className="reg-hint reg-people-form-note">{ready
        ? `From their registration: the name and photo are filled in, and they consented on the consent form. Nothing is on the website until you save.`
        : `For someone who did not register in the portal. Add only people who have agreed to have their name and photo on the website.`}</p>}
      <div className="reg-grid">
        <div className="reg-field">
          <label htmlFor={`person-${id}-name`}>Name</label>
          <p className="reg-hint" id={`person-${id}-name-hint`}>As it should be on the website.</p>
          <input id={`person-${id}-name`} name="name" className="reg-control" required maxLength={120} autoComplete="off" defaultValue={entry?.name ?? ready?.name ?? ''} aria-describedby={`person-${id}-name-hint`} />
        </div>
        <div className="reg-field">
          <label htmlFor={`person-${id}-role`}>Role<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id={`person-${id}-role-hint`}>Under the name.</p>
          <input id={`person-${id}-role`} name="role" className="reg-control" maxLength={120} autoComplete="off" defaultValue={entry ? entry.role ?? '' : ready ? firstRole[page] : ''} aria-describedby={`person-${id}-role-hint`} />
        </div>
        <div className="reg-field">
          <label htmlFor={`person-${id}-country`}>Country<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id={`person-${id}-country-hint`}>The country or territory they represent, after the role.</p>
          <input id={`person-${id}-country`} name="country" className="reg-control" maxLength={120} autoComplete="off" defaultValue={entry?.country ?? ''} aria-describedby={`person-${id}-country-hint`} />
        </div>
        <div className="reg-field">
          <label htmlFor={`person-${id}-place`}>Place on the page</label>
          <p className="reg-hint" id={`person-${id}-place-hint`}>People are shown in this order.</p>
          <select id={`person-${id}-place`} name="place" className="reg-control" defaultValue={place} aria-describedby={`person-${id}-place-hint`}>
            {[null, ...others].map((before, i) => <option key={before?.id ?? 'first'} value={i + 1}>{before ? `${i + 1}, after ${before.name}` : '1, first'}</option>)}
          </select>
        </div>
        <div className="reg-field reg-field-wide">
          <label htmlFor={`person-${id}-about`}>About them<span className="reg-optional"> (optional)</span></label>
          <p className="reg-hint" id={`person-${id}-about-hint`}>A sentence or two under their name, up to 600 characters.</p>
          <textarea id={`person-${id}-about`} name="about" className="reg-control" rows={3} maxLength={600} defaultValue={entry?.about ?? ''} aria-describedby={`person-${id}-about-hint`} />
        </div>
      </div>
      <div className="reg-people-photo">
        {shownPhoto ? <img className="reg-person-photo is-large" src={shownPhoto} alt="The photo for the website" /> : <span className="reg-person-photo is-large">No photo</span>}
        <div>
          <PhotoField key={photo.from === 'file' ? photo.url : photo.from} busy={busy} optional current={Boolean(shownPhoto)} words={{ save: 'Use this photo', saved: photo.from === 'file' ? 'New photo chosen' : 'This photo will be used' }}
            hint={`A clear photo of their face. JPG, PNG or HEIC (iPhone). Then move and zoom it to fit the frame. Without one, the page shows the ${one}’s initials.`}
            onSave={(blob) => setPhoto({ from: 'file', blob, url: URL.createObjectURL(blob) })} />
          <div className="reg-content-picture-actions">
            {portalPhoto && photo.from !== 'registration' && (entry ? entry.newerPhoto || photo.from !== 'as-is' : photo.from !== 'as-is') && (
              <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => setPhoto({ from: entry ? 'registration' : 'as-is' })}>Use the photo from their registration</button>)}
            {entry && photo.from !== 'as-is' && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => setPhoto({ from: 'as-is' })}>Keep the photo as it was</button>}
            {shownPhoto && !ready && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => setPhoto({ from: 'none' })}>No photo</button>}
          </div>
        </div>
      </div>
      <label className="reg-check reg-content-show"><input type="checkbox" name="published" defaultChecked={entry?.published ?? true} /><span>Show on the website</span></label>
      <Problem message={error} />
      <div className="reg-staff-form-actions">
        <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Saving…' : entry ? 'Save' : `Add to the ${title} page`}</button>
        <button type="button" className="reg-btn reg-btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

/* ------------------------------------------------------------------ */
/* The page's text                                                     */
/* ------------------------------------------------------------------ */

type Draft = PageSection & { key: number }
const MAX_SECTIONS = 8

function TextForm({ page, saved, onDone, onCancel }: { page: PeoplePageId; saved: PageText | null; onDone: (message: string) => void; onCancel: () => void }) {
  const from = saved ?? peoplePages[page].builtIn
  const nextKey = useRef(from.sections.length)
  const [intro, setIntro] = useState(from.intro)
  const [sections, setSections] = useState<Draft[]>(from.sections.map((section, key) => ({ ...section, key })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const change = (key: number, part: Partial<PageSection>) => setSections((all) => all.map((section) => (section.key === key ? { ...section, ...part } : section)))
  const move = (index: number, by: number) => setSections((all) => { const next = [...all]; [next[index], next[index + by]] = [next[index + by], next[index]]; return next })
  const run = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true)
    setError('')
    try { await work(); onDone(message) } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    void run(() => api(`${base(page)}/text`, { method: 'PUT', body: { intro, sections: sections.map(({ heading, body, linkUrl, linkLabel }) => ({ heading, body, linkUrl, linkLabel })) } }), 'Text saved.')
  }
  const original = () => {
    if (window.confirm('Go back to the original text? The changes made here will be lost.')) void run(() => api(`${base(page)}/text`, { method: 'DELETE' }), 'The page has its original text again.')
  }

  return (
    <form className="reg-staff-form reg-page-text-form" onSubmit={save} noValidate aria-label="Text on the page">
      <div className="reg-field">
        <label htmlFor="page-intro">Introduction</label>
        <p className="reg-hint" id="page-intro-hint">At the top of the page, beside its title.</p>
        <textarea id="page-intro" className="reg-control" rows={3} maxLength={600} value={intro} onChange={(e) => setIntro(e.target.value)} aria-describedby="page-intro-hint" />
      </div>
      <p className="reg-hint" id="page-text-rules">In the text of a section, leave an empty line between paragraphs, and start a line with “- ” to make a list. Email and web addresses become links by themselves. To link other words, write [the words](/registration) or [the words](https://ioling.org).</p>
      {sections.map((section, index) => (
        <fieldset key={section.key} className="reg-page-section">
          <legend>Section {index + 1}</legend>
          <div className="reg-field">
            <label htmlFor={`section-${section.key}-heading`}>Heading</label>
            <input id={`section-${section.key}-heading`} className="reg-control" maxLength={160} value={section.heading} onChange={(e) => change(section.key, { heading: e.target.value })} />
          </div>
          <div className="reg-field">
            <label htmlFor={`section-${section.key}-body`}>Text</label>
            <textarea id={`section-${section.key}-body`} className="reg-control" rows={8} maxLength={5000} value={section.body} onChange={(e) => change(section.key, { body: e.target.value })} aria-describedby="page-text-rules" />
          </div>
          <div className="reg-grid">
            <div className="reg-field">
              <label htmlFor={`section-${section.key}-link`}>Link under the text<span className="reg-optional"> (optional)</span></label>
              <p className="reg-hint" id={`section-${section.key}-link-hint`}>A page on this site, such as /registration, or an address starting with https://.</p>
              <input id={`section-${section.key}-link`} className="reg-control" maxLength={500} value={section.linkUrl ?? ''} onChange={(e) => change(section.key, { linkUrl: e.target.value })} aria-describedby={`section-${section.key}-link-hint`} />
            </div>
            <div className="reg-field">
              <label htmlFor={`section-${section.key}-label`}>Words of the link<span className="reg-optional"> (optional)</span></label>
              <p className="reg-hint" id={`section-${section.key}-label-hint`}>Without any, the link says “Read more”.</p>
              <input id={`section-${section.key}-label`} className="reg-control" maxLength={80} value={section.linkLabel ?? ''} onChange={(e) => change(section.key, { linkLabel: e.target.value })} aria-describedby={`section-${section.key}-label-hint`} />
            </div>
          </div>
          <div className="reg-content-actions">
            <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Up: move section ${index + 1}`}><ArrowUp size={15} aria-hidden="true" />Up</button>
            <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={index === sections.length - 1} onClick={() => move(index, 1)} aria-label={`Down: move section ${index + 1}`}><ArrowDown size={15} aria-hidden="true" />Down</button>
            <button type="button" className="reg-btn reg-btn-danger reg-btn-small" onClick={() => { if ((!section.heading && !section.body) || window.confirm(`Remove section ${index + 1}${section.heading ? `, “${section.heading}”` : ''}?`)) setSections((all) => all.filter((other) => other.key !== section.key)) }} aria-label={`Remove section ${index + 1}`}><Trash2 size={15} aria-hidden="true" />Remove</button>
          </div>
        </fieldset>
      ))}
      {sections.length < MAX_SECTIONS && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small reg-page-add" onClick={() => setSections((all) => [...all, { key: nextKey.current++, heading: '', body: '', linkUrl: null, linkLabel: null }])}><Plus size={15} aria-hidden="true" />Add a section</button>}
      <Problem message={error} />
      <div className="reg-staff-form-actions">
        <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save the text'}</button>
        <button type="button" className="reg-btn reg-btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
        {saved && <button type="button" className="reg-btn-link" onClick={original} disabled={busy}>Go back to the original text</button>}
      </div>
    </form>
  )
}

/* ------------------------------------------------------------------ */
/* The editor                                                          */
/* ------------------------------------------------------------------ */

type Open = { new: true } | { ready: Ready } | { entry: string } | null

export default function PeoplePageEditor({ page, start }: { page: PeoplePageId; start?: PagePerson | null }) {
  const { title, path, one, builtIn, nobodyYet } = peoplePages[page]
  const { data, error, reload } = useLoad<PageData>(base(page))
  const [open, setOpen] = useState<Open>(null)
  const [writing, setWriting] = useState(false)
  const [done, setDone] = useState('')
  const [textDone, setTextDone] = useState('')
  const [problem, setProblem] = useState('')
  const [adding, setAdding] = useState('')
  const people = data?.people ?? []
  const ready = data?.ready ?? []

  // Opened from the Jury or Volunteers list: straight to that person's form.
  const started = useRef(false)
  useEffect(() => {
    if (!data || started.current) return
    started.current = true
    const person = data.ready.find((r) => r.memberId === start?.memberId)
    if (person) setOpen({ ready: person })
    else if (data.people.some((p) => p.id === start?.personId)) setOpen({ entry: start!.personId! })
  }, [data, start])

  const show = (next: Open) => { setOpen(next); setDone(''); setProblem('') }
  const act = async (work: () => Promise<unknown>, message: string) => {
    setProblem('')
    setDone('')
    try { await work(); setDone(message); reload() } catch (e) { setProblem(errorText(e)) }
  }
  const finish = (message: string) => { setOpen(null); setDone(message); reload() }
  const move = (index: number, by: number) => {
    const ids = people.map((p) => p.id)
    ;[ids[index], ids[index + by]] = [ids[index + by], ids[index]]
    return act(() => api(`${base(page)}/order`, { method: 'PUT', body: { ids } }), 'Order saved.')
  }
  const patch = (entry: Entry, key: string, value: string, message: string) => act(() => {
    const form = new FormData()
    form.set(key, value)
    return api(`${base(page)}/${entry.id}`, { method: 'PATCH', form })
  }, message)
  const addEveryone = async () => {
    if (!window.confirm(`Put all ${ready.length} on the website’s ${title} page, each with their name and photo? You can change or hide any of them afterwards.`)) return
    setProblem('')
    setDone('')
    let added = 0
    try {
      for (const person of ready) {
        setAdding(`Adding ${added + 1} of ${ready.length}…`)
        const form = new FormData()
        for (const [key, value] of Object.entries({ memberId: person.memberId, name: person.name, role: firstRole[page] })) form.set(key, value)
        await api(base(page), { method: 'POST', form })
        added += 1
      }
      setDone(`${added} people are on the ${title} page.`)
    } catch (e) { setProblem(`${errorText(e)}${added ? ` ${added} of ${ready.length} were added before that.` : ''}`) }
    setAdding('')
    reload()
  }

  const waiting = data?.waiting
  const reasons = waiting ? [
    waiting.noPhoto && `${waiting.noPhoto} without a photo yet`,
    waiting.noAnswer && `${waiting.noAnswer} who ${waiting.noAnswer === 1 ? 'has' : 'have'} not answered the consent form`,
    waiting.declined && `${waiting.declined} who did not consent`,
  ].filter(Boolean) : []
  const onSite = people.filter((p) => p.shown).length
  const text = data?.text ?? builtIn

  return <>
    <Panel id={`${page}-page`} title={`${title} page`} intro={`The people on the website’s ${title} page, in this order. Changes reach the website within a minute.`}
      actions={<>
        <a className="reg-btn reg-btn-secondary" href={path} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden="true" />See the page</a>
        {!(open && 'new' in open) && <button type="button" className="reg-btn reg-btn-primary" onClick={() => show({ new: true })}><Plus size={17} aria-hidden="true" />Add a person</button>}
      </>}>
      <Problem message={error || problem} />
      <Done message={adding || done} />
      {open && 'new' in open && <PersonForm page={page} people={people} onDone={finish} onCancel={() => show(null)} />}
      {open && 'ready' in open && <PersonForm key={open.ready.memberId} page={page} ready={open.ready} people={people} onDone={finish} onCancel={() => show(null)} />}

      {data && !(open && !('entry' in open)) && (ready.length > 0 || waiting!.total > 0) && (
        <div className="reg-people-ready">
          <h3>{ready.length ? `Ready to add: ${ready.length}` : 'Nobody new to add'}</h3>
          {ready.length > 0 && <p className="reg-hint">They signed up in the portal, uploaded a photo and consented. Their name and photo come along.</p>}
          {ready.length > 0 && <ul>{ready.map((person) => (
            <li key={person.memberId}>
              <PersonPhoto src={`${registeredPhoto(page, person.memberId)}?v=${person.photoId}`} name={person.name} />
              <strong>{person.name}</strong>
              <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={Boolean(adding)} onClick={() => show({ ready: person })} aria-label={`Add to the page: ${person.name}`}><UserPlus size={15} aria-hidden="true" />Add to the page</button>
            </li>
          ))}</ul>}
          {ready.length > 1 && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={Boolean(adding)} onClick={() => void addEveryone()}>Add all {ready.length}</button>}
          {reasons.length > 0 && <p className="reg-hint">Signed up, but not ready: {reasons.join(', ')}.</p>}
        </div>
      )}

      {data && <p className="reg-hint reg-people-count">{people.length ? `${people.length} ${people.length === 1 ? 'person' : 'people'}, ${onSite} shown on the website.` : `Nobody is on the page yet.${nobodyYet ? ` It says: “${nobodyYet}”` : ` It shows its text only.`}`}</p>}
      <ol className="reg-content-slides reg-content-people">
        {people.map((entry, index) => (
          <li key={entry.id} className={entry.shown ? undefined : 'is-hidden'}>
            {open && 'entry' in open && open.entry === entry.id ? <PersonForm page={page} entry={entry} people={people} onDone={finish} onCancel={() => show(null)} /> : <>
              <PersonPhoto src={entry.photoUrl} name={entry.name} />
              <div className="reg-content-slide-text">
                <p className="reg-content-meta">{index + 1}. {!entry.published && <span className="reg-chip is-later">Hidden</span>}{entry.published && entry.blockedBy && <span className="reg-chip is-attention">Not shown</span>}</p>
                <h3>{entry.name}</h3>
                {(entry.role || entry.country) && <p>{[entry.role, entry.country].filter(Boolean).join(', ')}</p>}
                {entry.about && <p className="reg-people-about">{entry.about}</p>}
                {entry.blockedBy && <p className="reg-people-blocked">{notShown[entry.blockedBy]}</p>}
                {entry.newerPhoto && !entry.blockedBy && <p className="reg-people-newer">They uploaded a newer photo in the portal. <button type="button" className="reg-inline-btn" onClick={() => void patch(entry, 'photo', 'registration', `${entry.name}: the newer photo is on the page.`)}>Use the newer photo</button></p>}
              </div>
              <div className="reg-content-actions">
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => show({ entry: entry.id })} aria-label={`Change ${entry.name}`}><Pencil size={15} aria-hidden="true" />Change</button>
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={index === 0} onClick={() => void move(index, -1)} aria-label={`Up: move ${entry.name}`}><ArrowUp size={15} aria-hidden="true" />Up</button>
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" disabled={index === people.length - 1} onClick={() => void move(index, 1)} aria-label={`Down: move ${entry.name}`}><ArrowDown size={15} aria-hidden="true" />Down</button>
                <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => void patch(entry, 'published', String(!entry.published), entry.published ? `${entry.name} is hidden.` : `${entry.name} is shown again.`)} aria-label={`${entry.published ? 'Hide' : 'Show'} ${entry.name}`}>
                  {entry.published ? <><EyeOff size={15} aria-hidden="true" />Hide</> : <><Eye size={15} aria-hidden="true" />Show</>}
                </button>
                {entry.photoUrl && <a className="reg-btn reg-btn-secondary reg-btn-small" href={`${base(page)}/${entry.id}/photo?download=1`} download aria-label={`Photo: download the one of ${entry.name}`}><Download size={15} aria-hidden="true" />Photo</a>}
                <button type="button" className="reg-btn reg-btn-danger reg-btn-small" onClick={() => { if (window.confirm(`Take ${entry.name} off the ${title} page?${entry.memberId ? ' Their registration stays as it is, and you can add them again.' : ' This cannot be undone.'}`)) void act(() => api(`${base(page)}/${entry.id}`, { method: 'DELETE' }), `${entry.name} is off the page.`) }} aria-label={`Remove ${entry.name}`}><Trash2 size={15} aria-hidden="true" />Remove</button>
              </div>
            </>}
          </li>
        ))}
      </ol>
      {data && !people.length && !ready.length && !waiting!.total && <Note>A {one} appears here to be added once they have signed up in the portal, uploaded their photo and consented on the consent form. You can also add a person by hand.</Note>}
    </Panel>

    {data && <Panel id={`${page}-text`} title="Text on the page" intro={`The introduction and the sections below the people.${page === 'volunteers' ? ' The application form stays at the end of the page.' : ''}${nobodyYet ? ` While nobody is shown, the first section also ends with: “${nobodyYet}”` : ''}`}
      actions={!writing && <button type="button" className="reg-btn reg-btn-secondary" onClick={() => { setWriting(true); setTextDone('') }}><Pencil size={16} aria-hidden="true" />Change the text</button>}>
      <Done message={textDone} />
      {writing ? <TextForm page={page} saved={data.text} onDone={(message) => { setWriting(false); setTextDone(message); reload() }} onCancel={() => setWriting(false)} /> : (
        <div className="reg-page-text">
          <p className="reg-page-intro">{text.intro}</p>
          {text.sections.map((section, i) => (
            <section key={`${i}-${section.heading}`}>
              <h3>{section.heading}</h3>
              <PageProse text={section.body} />
              {section.linkUrl && <p className="reg-content-link">Link: {section.linkLabel || 'Read more'} → {section.linkUrl}</p>}
            </section>
          ))}
        </div>
      )}
    </Panel>}
  </>
}
