// The volunteer application form on the Volunteers page (meeting of 24 Dec 2026). It sends to the registration API
// (server/volunteers.js), which checks every answer again, keeps the CV and emails a confirmation. The fields are a first
// version until the organisers confirm the final list.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Check, CircleAlert } from 'lucide-react'
import nationalities from '../server/nationalities.json'
import PhoneField from './registration/PhoneField'
import { savedPhoneProblem } from './registration/phone'
import './registration/phone.css'

const MAX_CV_BYTES = 10 * 1024 * 1024
const ORGANISERS = 'iol2027.th@gmail.com'
const countries = nationalities.map((n) => n.name)

type Problems = Record<string, string>
/** In the order of the form, so the first problem is the first one down the page. */
const order = ['fullName', 'email', 'age', 'organisation', 'country', 'phone', 'languages', 'days', 'cv', 'about', 'consent']
/** 21 July 2027 is a Wednesday. */
const days = ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'].map((weekday, i) => ({ weekday, day: 21 + i }))

function check(form: FormData): Problems {
  const text = (name: string) => String(form.get(name) ?? '').trim()
  const cv = form.get('cv')
  const out: Problems = {}
  if (!text('fullName')) out.fullName = 'Enter your full name.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text('email'))) out.email = 'Enter your email, like name@example.com.'
  if (!text('country')) out.country = 'Choose the country you live in.'
  const phone = text('phone') ? savedPhoneProblem(text('phone')) : 'Enter your phone number.'
  if (phone) out.phone = phone
  if (!/^\d{1,3}$/.test(text('age')) || Number(text('age')) > 100) out.age = 'Enter your age on 21 July 2027, in years.'
  else if (Number(text('age')) < 20) out.age = 'You must be 20 or over on 21 July 2027.'
  if (!text('languages')) out.languages = 'Enter the languages you speak.'
  if (!form.getAll('days').length) out.days = 'Choose the days you can help.'
  if (!(cv instanceof File) || !cv.name) out.cv = 'Add your CV as a PDF.'
  else if (!/\.pdf$/i.test(cv.name) && cv.type !== 'application/pdf') out.cv = 'The file must be a PDF.'
  else if (cv.size > MAX_CV_BYTES) out.cv = 'Larger than 10 MB. Add a smaller PDF.'
  if (form.get('consent') !== 'yes') out.consent = 'Tick this box to send your application.'
  return out
}

/** The line under a field, kept free for its message, so nothing moves when one appears. */
const Below = ({ id, problem }: { id: string; problem?: string }) => <div className="vol-below">
  {problem && <p className="vol-problem" id={`${id}-problem`}><CircleAlert size={16} aria-hidden="true" />{problem}</p>}
</div>

function Field({ name, label, hint, problem, wide, children }: {
  name: string; label: string; hint?: string; problem?: string; wide?: boolean
  children: (props: { id: string; name: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode
}) {
  const id = `vol-${name}`
  const describedBy = [hint && `${id}-hint`, problem && `${id}-problem`].filter(Boolean).join(' ') || undefined
  return <div className={`vol-field${wide ? ' vol-field-wide' : ''}${problem ? ' has-problem' : ''}`}>
    <label htmlFor={id}>{label}</label>
    {hint && <p className="vol-hint" id={`${id}-hint`}>{hint}</p>}
    {children({ id, name, 'aria-describedby': describedBy, 'aria-invalid': problem ? true : undefined })}
    <Below id={id} problem={problem} />
  </div>
}

export default function VolunteerForm() {
  const [problems, setProblems] = useState<Problems>({})
  const [failed, setFailed] = useState('')
  const [sending, setSending] = useState(false)
  const [sentTo, setSentTo] = useState('')
  const [chosenDays, setChosenDays] = useState<number[]>([])
  // The phone's country code follows the country they live in, until they choose another.
  const [phoneStart, setPhoneStart] = useState({ home: '', value: '' })
  const formRef = useRef<HTMLFormElement>(null)
  const doneRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (sentTo) doneRef.current?.focus() }, [sentTo])

  const show = (found: Problems) => {
    setProblems(found)
    const first = order.find((name) => found[name])
    // Once React has drawn the messages, so the field is announced with its own.
    if (first) window.setTimeout(() => formRef.current?.querySelector<HTMLElement>(`#vol-${first}`)?.focus(), 0)
  }
  const solved = (name: string) => { if (problems[name]) setProblems(({ [name]: _gone, ...rest }) => rest) }
  /** A field put right loses its message as soon as it is changed. */
  const edited = (event: FormEvent<HTMLFormElement>) => {
    const field = event.target as HTMLInputElement
    if (field.name === 'country') setPhoneStart({ home: field.value, value: String(new FormData(event.currentTarget).get('phone') ?? '') })
    solved(field.name || field.id.replace('vol-', ''))
  }

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending) return
    const form = new FormData(event.currentTarget)
    setFailed('')
    const found = check(form)
    show(found)
    if (Object.keys(found).length) return
    setSending(true)
    try {
      const response = await fetch('/api/volunteers/applications', { method: 'POST', headers: { 'X-IOL-Request': '1' }, body: form })
      if (response.ok) { setSentTo(String(form.get('email')).trim()); return }
      const answer = await response.json().catch(() => null) as { error?: string; fields?: Problems } | null
      if (answer?.fields) show(answer.fields)
      else setFailed(answer?.error ?? `Your application could not be sent. Please try again, or write to ${ORGANISERS}.`)
    } catch {
      setFailed('Your application could not be sent. Check your internet connection and try again: everything you typed is still here.')
    } finally {
      setSending(false)
    }
  }

  if (sentTo) return <div className="vol-done" role="status">
    <span className="vol-done-mark"><Check size={24} aria-hidden="true" /></span>
    <h3 ref={doneRef} tabIndex={-1}>We have received your application.</h3>
    <p>A confirmation is on its way to <strong>{sentTo}</strong>. If it does not arrive, look in your spam folder.</p>
    <p>The organisers read every application and choose the volunteers. If you are chosen, we will email you an invitation code to register.</p>
  </div>

  const count = Object.keys(problems).length
  return <form className="vol-form" ref={formRef} onSubmit={send} onChange={edited} noValidate>
    <Field name="fullName" label="Full name" problem={problems.fullName}>{(field) => <input {...field} type="text" autoComplete="name" maxLength={120} />}</Field>
    <Field name="email" label="Email" problem={problems.email}>{(field) => <input {...field} type="email" autoComplete="email" maxLength={200} />}</Field>
    <Field name="age" label="Age on 21 July 2027" hint="Volunteers must be 20 or over on that day." problem={problems.age}>{(field) => <input {...field} type="text" inputMode="numeric" maxLength={3} autoComplete="off" />}</Field>
    <Field name="organisation" label="University or workplace (optional)" hint="Where you study or work now." problem={problems.organisation}>{(field) => <input {...field} type="text" autoComplete="organization" maxLength={160} />}</Field>
    <Field name="country" label="Country" hint="Where you live now." problem={problems.country}>{(field) => <select {...field} defaultValue="" autoComplete="country-name">
      <option value="" disabled>Choose a country</option>
      <option value="Thailand">Thailand</option>
      <optgroup label="All countries and territories">{countries.filter((name) => name !== 'Thailand').map((name) => <option key={name} value={name}>{name}</option>)}</optgroup>
    </select>}</Field>
    <Field name="phone" label="Phone" hint="A number you can be reached on during the event." problem={problems.phone}>{(field) => <PhoneField key={phoneStart.home} id={field.id} name={field.name} value={phoneStart.value} label="Phone"
      home={phoneStart.home} describedBy={field['aria-describedby']} invalid={field['aria-invalid']} onEdit={() => solved('phone')} />}</Field>
    <Field name="languages" label="Languages you speak" hint="With your level in each, for example: Thai (first language), English (fluent)." problem={problems.languages} wide>{(field) => <input {...field} type="text" autoComplete="off" maxLength={300} />}</Field>
    <div className={`vol-field vol-field-wide${problems.days ? ' has-problem' : ''}`} role="group" aria-labelledby="vol-days-label" aria-describedby={`vol-days-hint${problems.days ? ' vol-days-problem' : ''}`}>
      <div className="vol-days-head"><span id="vol-days-label">Days you can help, July 2027</span>
        <button type="button" onClick={() => { setChosenDays(chosenDays.length === days.length ? [] : days.map((d) => d.day)); solved('days') }}>{chosenDays.length === days.length ? 'Clear all' : 'Choose all'}</button></div>
      <p className="vol-hint" id="vol-days-hint">You must be available within these dates: 21 to 28 July 2027.</p>
      <div className="vol-days">{days.map(({ weekday, day }, i) => <label key={day}>
        <input id={i ? undefined : 'vol-days'} type="checkbox" name="days" value={day} checked={chosenDays.includes(day)} onChange={(e) => setChosenDays(e.target.checked ? [...chosenDays, day] : chosenDays.filter((d) => d !== day))} />
        <span>{weekday} <strong>{day}</strong></span></label>)}</div>
      <Below id="vol-days" problem={problems.days} />
    </div>
    <Field name="cv" label="CV" hint="One PDF, up to 10 MB." problem={problems.cv} wide>{(field) => <input {...field} type="file" accept="application/pdf,.pdf" />}</Field>
    <Field name="about" label="About you (optional)" hint="Your experience with the IOL or similar events, and anything else the organisers should know." problem={problems.about} wide>{(field) => <textarea {...field} rows={5} maxLength={2000} />}</Field>
    <div className={`vol-field vol-field-wide${problems.consent ? ' has-problem' : ''}`}>
      <label className="vol-check"><input id="vol-consent" type="checkbox" name="consent" value="yes" aria-invalid={problems.consent ? true : undefined} aria-describedby={problems.consent ? 'vol-consent-problem' : undefined} />
        <span>The IOL 2027 organisers may use these details and my CV to choose volunteers and to contact me about it.</span></label>
      <p className="vol-hint"><a className="inline-link" href="/privacy">How we handle personal data</a></p>
      <Below id="vol-consent" problem={problems.consent} />
    </div>
    {/* For programs that fill in every field; people neither see it nor reach it with the keyboard. */}
    <div className="vol-extra" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
    <div className="vol-send">
      <button className="pill" type="submit" disabled={sending}>{sending ? 'Sending…' : 'Send application'} <span><ArrowRight size={16} aria-hidden="true" /></span></button>
      <div className="vol-outcome" role="alert">{failed ? <p className="vol-problem"><CircleAlert size={16} aria-hidden="true" />{failed}</p> : count > 0 && <p className="vol-problem"><CircleAlert size={16} aria-hidden="true" />{count === 1 ? 'One answer needs' : `${count} answers need`} another look.</p>}</div>
      <p className="vol-hint">Questions? Write to <a className="inline-link" href={`mailto:${ORGANISERS}?subject=Volunteering%20at%20IOL%202027`}>{ORGANISERS}</a>.</p>
    </div>
  </form>
}
