// Form pieces shared by the national representative portal, sign-in screens and the staff back office.
import { lazy, Suspense, useRef, useState, type ComponentType, type InputHTMLAttributes, type ReactNode } from 'react'
import { Check, CircleAlert, Clock, Eye, EyeOff, Hourglass, LogOut } from 'lucide-react'
import { ApiError, roleBeside, type User } from './api'
import { mail, selectOptions, type Field } from './portalData'
import type { PhoneProps } from './PhoneField'
import { IdNumberField } from './IdNumberField'

export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
export const formatDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
/** "12 May 2027": deadlines are given as dates, not as days left (the professor, 17 Nov 2026). */
export const longDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
export const daysBetween = (from: string, to: string) => Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000)
export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong. Please try again.')

// The numbering rules of every country are not small, so they load with the first phone field, not with the portal.
// If they cannot load (a new version went live while the page was open), the number is typed in full, code and all.
const PlainPhone = ({ id, name, value, disabled, describedBy }: { id: string; name: string; value: string; disabled?: boolean; describedBy?: string }) => (
  <input id={id} name={name} type="tel" className="reg-control" defaultValue={value} disabled={disabled} autoComplete="off" placeholder="+66 81 234 5678" aria-describedby={describedBy} />
)
const PhoneField = lazy<ComponentType<PhoneProps>>(() => import('./PhoneField').catch(() => ({ default: PlainPhone })))
// The flags load with the first list of countries; without them the nationality is typed, and the server reads it.
const PlainNationality = ({ id, name, value, disabled, describedBy }: { id: string; name: string; value: string; disabled?: boolean; describedBy?: string }) => (
  <input id={id} name={name} className="reg-control" defaultValue={value} disabled={disabled} autoComplete="off" aria-describedby={describedBy} />
)
const NationalityField = lazy<ComponentType<PhoneProps>>(() => import('./NationalityField').catch(() => ({ default: PlainNationality })))

/**
 * `tools`: buttons that fill a group of choices at once, shown under its heading (the travel step's people).
 * `missing`: a required answer still empty on something already saved, marked in red until it is given. `below` puts
 * the error of a group of choices under it, where the person has just clicked. `onEdit` is for controls whose change
 * the form cannot see by itself (the phone's country).
 */
type FieldProps = { field: Field; idPrefix: string; error?: string; wide?: boolean; disabled?: boolean; tools?: ReactNode; missing?: boolean; below?: boolean; onEdit?: () => void }
const RequiredMark = () => <span className="reg-required">Required</span>

/**
 * Choices follow one rule (UX overhaul, 17 Dec 2026): up to five options show as radio buttons, all in view; more
 * than five as a dropdown. Short answers sit side by side.
 */
export const asRadios = (field: Field, options: string[]) => field.kind === 'radio' || (field.kind === 'select' && !field.other && options.length > 0 && options.length <= 5)
const inlineChoices = (options: string[]) => options.every((o) => o.length <= 12) || (options.length <= 3 && options.every((o) => o.length <= 24))

/**
 * A select with "Other", which then asks which in words. The form sends one value under the field's label: the
 * chosen option, or what was typed.
 */
function SelectWithOther({ field, id, options, common }: { field: Field; id: string; options: string[]; common: Record<string, unknown> }) {
  const listed = options.filter((o) => o !== 'Other')
  const typed = Boolean(field.value) && !listed.includes(field.value)
  const [choice, setChoice] = useState(typed ? 'Other' : field.value)
  const [other, setOther] = useState(typed ? field.value : '')
  const { name: _name, defaultValue: _default, ...rest } = common
  return <>
    <select {...rest} value={choice} onChange={(e) => setChoice(e.target.value)}>
      <option value="">Choose…</option>
      {options.map((option) => <option key={option} value={option}>{option}</option>)}
    </select>
    {choice === 'Other' && <>
      <label className="reg-other-label" htmlFor={`${id}-other`}>Which language?</label>
      <input id={`${id}-other`} className="reg-control" value={other} disabled={Boolean(common.disabled)} onChange={(e) => setOther(e.target.value)} />
    </>}
    <input type="hidden" name={field.label} value={choice === 'Other' ? other.trim() : choice} />
  </>
}

/**
 * A display or badge name (meeting of 22 Dec 2026): the official name, greyed out, until the box below is ticked. The
 * form copies the official name here as it is typed (Workspace); read-only rather than disabled, so it is still sent.
 */
function FollowingInput({ field, follows, id, common }: { field: Field; follows: NonNullable<Field['follows']>; id: string; common: Record<string, unknown> }) {
  const [own, setOwn] = useState(Boolean(follows.own))
  const input = useRef<HTMLInputElement>(null)
  // The different name as typed, so unticking the box by mistake does not lose it.
  const typed = useRef('')
  const toggle = (on: boolean) => {
    setOwn(on)
    const el = input.current
    if (!el) return
    if (on && typed.current) el.value = typed.current
    if (!on) typed.current = el.value
    const source = el.form?.elements.namedItem(follows.field)
    if (!on && source instanceof HTMLInputElement && source.value.trim()) el.value = source.value
    if (on) window.setTimeout(() => { el.focus(); el.select() }, 0)
  }
  return <>
    <input {...common} ref={input} type="text" readOnly={!own} />
    <label className="reg-follow-tick">
      <input type="checkbox" id={`${id}-own`} name={`${field.label} is different`} value="yes" defaultChecked={own} disabled={Boolean(common.disabled)} onChange={(e) => toggle(e.target.checked)} />
      <span>{follows.tick}</span>
    </label>
  </>
}

export function FieldControl({ field, idPrefix, error, wide, disabled, tools, missing, below, onEdit }: FieldProps) {
  const id = `${idPrefix}-${slug(field.label)}`
  const hintId = field.help || field.thai?.help ? `${id}-hint` : undefined
  const listId = field.helpList?.length ? `${id}-hint-list` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, listId, errorId].filter(Boolean).join(' ') || undefined
  const hintList = listId && <ul className="reg-hint reg-hint-list" id={listId}>{field.helpList!.map((item) => <li key={item}>{item}</li>)}</ul>
  const kind = field.kind ?? 'text'
  const options = field.options ?? selectOptions[field.label] ?? []
  const isWide = wide || kind === 'textarea' || kind === 'checkboxes'
  const shown = (option: string) => field.optionLabels?.[option] ?? option

  const off = disabled || field.disabled
  const radios = asRadios(field, options)
  const need = missing && !error ? ' is-missing' : ''
  if (kind === 'checkboxes' || radios) {
    const why = error && <p className="reg-error" id={errorId} role={below ? 'alert' : undefined}><CircleAlert size={16} aria-hidden="true" />{error}</p>
    // Checkbox values are kept comma-separated in field.value; a radio's is the one chosen.
    const chosen = radios ? [field.value] : field.value.split(',').map((v) => v.trim()).filter(Boolean)
    return (
      <fieldset id={`${id}-group`} className={`reg-field reg-field-wide${error ? ' has-error' : ''}${need}${field.hidden ? ' reg-is-hidden' : ''}`} aria-describedby={describedBy} disabled={off}>
        <legend>{field.label}{field.optional && <span className="reg-optional"> (optional)</span>}{need && <RequiredMark />}</legend>
        {field.help && <p className="reg-hint" id={hintId}>{field.help}</p>}
        {hintList}
        {!below && why}
        {tools && options.length > 0 && <div className="reg-tick-tools">{tools}</div>}
        {options.length ? (
          <div className={radios ? `reg-radios${inlineChoices(options.map(shown)) ? ' is-inline' : ''}` : 'reg-checks'}>
            {options.map((option, i) => {
              const taken = field.unavailable?.[option]
              return (
                <label key={option} className={`reg-check${taken ? ' is-unavailable' : ''}`}>
                  <input id={i === 0 ? id : undefined} type={radios ? 'radio' : 'checkbox'} name={field.label} value={option} defaultChecked={chosen.includes(option)} disabled={Boolean(taken)}
                    aria-invalid={error ? true : undefined} />
                  <span>{shown(option)}{taken && <small>{taken}</small>}</span>
                </label>
              )
            })}
          </div>
        ) : <p className="reg-hint">Add people first.</p>}
        {below && why}
      </fieldset>
    )
  }

  // Names, numbers and codes are not words: no spelling underlines, and no autofill with the signed-in person's own
  // details, since these forms are mostly about other people.
  const common = {
    id, name: field.label, defaultValue: field.value, disabled: off,
    'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined,
    className: 'reg-control', autoComplete: 'off', spellCheck: kind === 'textarea' ? undefined : false,
  }
  return (
    <div className={`reg-field${isWide ? ' reg-field-wide' : ''}${field.half ? ' reg-field-half' : ''}${error ? ' has-error' : ''}${need}${field.hideWhenThai ? ' reg-hide-thai' : ''}${field.hidden ? ' reg-is-hidden' : ''}`}>
      {/* A passport field reads differently for someone using a Thai ID card; the form's class decides which shows. */}
      <label htmlFor={id}>{field.thai ? <><span className="reg-when-passport">{field.label}</span><span className="reg-when-thai">{field.thai.label}</span></> : field.label}{field.optional && <span className="reg-optional"> (optional)</span>}{need && <RequiredMark />}</label>
      {(field.help || field.thai?.help) && <p className="reg-hint" id={hintId ?? `${id}-hint`}>{field.thai ? <><span className="reg-when-passport">{field.help}</span><span className="reg-when-thai">{field.thai.help}</span></> : field.help}</p>}
      {hintList}
      {error && <p className="reg-error" id={errorId}><CircleAlert size={16} aria-hidden="true" />{error}</p>}
      {kind === 'select' && field.other ? (
        <SelectWithOther field={field} id={id} options={options} common={common} />
      ) : kind === 'select' ? (
        <select {...common}>
          <option value="">Choose…</option>
          {/* An option that cannot be chosen here shows greyed out, with why. */}
          {options.map((option) => <option key={option} value={option} disabled={Boolean(field.unavailable?.[option])}>{field.unavailable?.[option] ? `${shown(option)} (${field.unavailable[option]})` : shown(option)}</option>)}
        </select>
      ) : kind === 'textarea' ? (
        <textarea {...common} rows={3} />
      ) : kind === 'tel' ? (
        <Suspense fallback={<><input {...common} key="loading" type="hidden" /><span className="reg-control" aria-hidden="true" /></>}>
          <PhoneField id={id} name={field.label} label={field.label} value={field.value} disabled={off} describedBy={describedBy} invalid={Boolean(error)} home={field.home} onEdit={onEdit} />
        </Suspense>
      ) : kind === 'nationality' ? (
        <Suspense fallback={<><input {...common} key="loading" type="hidden" /><span className="reg-control" aria-hidden="true" /></>}>
          <NationalityField id={id} name={field.label} label={field.label} value={field.value} disabled={off} describedBy={describedBy} invalid={Boolean(error)} home={field.home} onEdit={onEdit} />
        </Suspense>
      ) : kind === 'id-number' ? (
        <IdNumberField id={id} name={field.label} value={field.value} disabled={off} describedBy={describedBy} invalid={Boolean(error)} />
      ) : field.follows ? (
        <FollowingInput field={field} follows={field.follows} id={id} common={common} />
      ) : (
        <input {...common} type={kind} min={kind === 'number' ? 0 : field.min} max={field.max} inputMode={kind === 'number' ? 'numeric' : undefined} />
      )}
    </div>
  )
}

export function Facts({ items, compact }: { items: { label: string; value: string; help?: string }[]; compact?: boolean }) {
  return (
    <dl className={`reg-facts${compact ? ' reg-facts-compact' : ''}`}>
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}{item.help && <small>{item.help}</small>}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * One part of a step on a card of its own, so the parts of a long step read as separate things. `number` gives the
 * order to do them in (Payment); `done` turns the number into a tick. `status` sits on the right: a chip, usually.
 */
/**
 * What happens after a step hands over to someone else or to the world outside the portal (the bank, Finance, parents
 * signing forms, the organisers' emails): who acts, how long it takes, how you will know, and what to do meanwhile.
 * The same card wherever it happens, so nobody is left wondering whether to wait (29 Nov 2026).
 */
export function Handoff({ id, title, who, when, know, meanwhile, action }: {
  id: string; title: ReactNode; who?: ReactNode; when?: ReactNode; know?: ReactNode; meanwhile?: ReactNode; action?: ReactNode
}) {
  const rows = [['Who', who], ['How long', when], ['You will know', know], ['Meanwhile', meanwhile]].filter(([, text]) => text)
  return (
    <section className="reg-handoff" id={id} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}><Hourglass size={20} aria-hidden="true" /><span>{title}</span></h3>
      <dl className="reg-handoff-rows">
        {rows.map(([label, text]) => <div key={String(label)}><dt>{label}</dt><dd>{text}</dd></div>)}
      </dl>
      {action && <div className="reg-handoff-action">{action}</div>}
    </section>
  )
}

/** An email named the way it appears in an inbox: who it is from, and its subject. */
export function EmailName({ subject }: { subject: string }) {
  return <>an email from <strong>{mail.from}</strong>, “{subject}”</>
}

export function Card({ id, title, intro, number, done, status, children, className }: {
  id: string; title: ReactNode; intro?: ReactNode; number?: number; done?: boolean; status?: ReactNode; children?: ReactNode; className?: string
}) {
  return (
    <section className={`reg-card${className ? ` ${className}` : ''}`} id={id} aria-labelledby={`${id}-title`}>
      <header className="reg-card-head">
        {number !== undefined && (
          <span className={`reg-card-number${done ? ' is-done' : ''}`} aria-hidden="true">{done ? <Check size={16} strokeWidth={3} /> : number}</span>
        )}
        <div className="reg-card-title">
          <h3 id={`${id}-title`}>{number !== undefined && <span className="reg-visually-hidden">{`Part ${number}${done ? ', done' : ''}: `}</span>}{title}</h3>
          {intro && <p>{intro}</p>}
        </div>
        {status && <div className="reg-card-status">{status}</div>}
      </header>
      {children}
    </section>
  )
}

/** A short status beside a card or a button: ok (green), attention (amber) or later (grey). */
export function Chip({ tone, children }: { tone: 'ok' | 'attention' | 'later'; children: ReactNode }) {
  const Icon = tone === 'ok' ? Check : tone === 'attention' ? CircleAlert : Clock
  return <span className={`reg-chip is-${tone}`}><Icon size={13} strokeWidth={tone === 'ok' ? 3 : 2} aria-hidden="true" />{children}</span>
}

export function focusFirstError(container: HTMLElement | null) {
  requestAnimationFrame(() => container?.querySelector<HTMLElement>('[aria-invalid="true"], .reg-dropzone.has-error input')?.focus())
}

export function Alert({ children }: { children: ReactNode }) {
  return children ? <p className="reg-error reg-section-error" role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{children}</span></p> : null
}

export function TextField({ name, label, hint, error, idPrefix = 'acc', ...input }: { name: string; label: string; hint?: string; error?: string; idPrefix?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = `${idPrefix}-${name}`
  // A password can be shown while typing, to catch a typo.
  const [shown, setShown] = useState(false)
  const password = input.type === 'password'
  const control = (
    <input id={id} name={name} className="reg-control" aria-invalid={error ? true : undefined}
      aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined} {...input}
      type={password && shown ? 'text' : input.type} />
  )
  return (
    <div className={`reg-field${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {hint && <p className="reg-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="reg-error" id={`${id}-error`}><CircleAlert size={16} aria-hidden="true" />{error}</p>}
      {password ? (
        <div className="reg-password">
          {control}
          <button type="button" className="reg-password-toggle" aria-controls={id} aria-pressed={shown} onClick={() => setShown(!shown)}>
            {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            <span className="reg-visually-hidden">{shown ? 'Hide' : 'Show'} {label.toLowerCase()}</span>
          </button>
        </div>
      ) : control}
    </div>
  )
}

/** Set by the registration workspace while a form has unsaved changes, so signing out asks first; `ask` asks, and saves if wanted. */
export const unsavedWork: { current: boolean; ask?: (leave: () => void) => void } = { current: false }

/** Who is signed in and the way out, at the top right of the page header. */
export function SessionBar({ user, onSignOut }: { user?: User | null; onSignOut?: () => void }) {
  const signOut = () => {
    if (unsavedWork.current && unsavedWork.ask) unsavedWork.ask(() => onSignOut?.())
    else onSignOut?.()
  }
  if (!user) return null
  const staffRole = user.role === 'team_leader' || user.role === 'participant' ? '' : roleBeside(user.fullName, user.role)
  return (
    <div className="reg-head-session">
      {user && <span className="reg-head-who">Signed in as <strong>{user.fullName || user.email}</strong>{staffRole && <span className="reg-head-role">, {staffRole}</span>}</span>}
      {user && onSignOut && <button type="button" className="reg-head-signout" onClick={signOut}><LogOut size={15} aria-hidden="true" />Sign out</button>}
    </div>
  )
}

/** The dark band that opens every signed-in page: what this is, whose it is, and (aside) where things stand. */
/** `compact` keeps it short on phones, for pages that need their first screen (the badge scanner). */
export function PageHead({ title, intro, session, aside, compact, children }: {
  title: ReactNode; intro?: ReactNode; session?: ReactNode; aside?: ReactNode; compact?: boolean; children?: ReactNode
}) {
  return (
    <header className={`reg-head${compact ? ' reg-head-compact' : ''}`}>
      <div className="wrap">
        <div className="reg-head-top">{session}</div>
        <div className="reg-head-main">
          <div className="reg-head-title">
            <h1>{title}</h1>
            {intro && <p className="reg-head-intro">{intro}</p>}
            {children}
          </div>
          {aside}
        </div>
      </div>
    </header>
  )
}
