// A phone number in two parts (the user, 22 Dec 2026): the country, chosen from a list with flags, then the number.
// The form sends one value under the field's name, "+66812345678" (see phone.ts).
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, CircleAlert, Globe, Search } from 'lucide-react'
import { countries, countryNamed, countryOf, exampleOf, findCountries, flagOf, phoneDoubt, phoneProblem, readPhone, splitPhone, type CountryCode } from './phone'

export type PhoneProps = {
  id: string; name: string; value: string; label: string; disabled?: boolean; describedBy?: string; invalid?: boolean
  /** The country or territory this registration is for: its code is chosen to begin with, and comes first in the list. */
  home?: string
  onEdit?: () => void
}

const Flag = ({ code }: { code: string }) => <img className="reg-flag" src={flagOf(code)} alt="" width={24} height={16} loading="lazy" decoding="async" />

export default function PhoneField({ id, name, value, label, disabled, describedBy, invalid, home, onEdit }: PhoneProps) {
  const own = useMemo(() => countryNamed(home), [home])
  const start = useMemo(() => splitPhone(value, own), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [country, setCountry] = useState<CountryCode | undefined>(start.country)
  const [text, setText] = useState(start.national)
  const [full, setFull] = useState(value)
  // A number still being typed is not called wrong until the person leaves the field; too many digits shows at once.
  const [problem, setProblem] = useState<string | null>(() => phoneProblem(start.national, start.country))
  const [doubt, setDoubt] = useState<string | null>(() => phoneDoubt(start.national, start.country))
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const sent = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()
  const at = countryOf(country)

  const found = useMemo(() => {
    const matches = findCountries(term)
    if (term || !own) return matches
    return [countryOf(own)!, ...matches.filter((c) => c.code !== own)]
  }, [term, own])

  // Set at once as well as in state: the form reads its fields on the same event.
  const keep = (typed: string, from?: CountryCode) => { const next = readPhone(typed, from).value; setFull(next); if (sent.current) sent.current.value = next }
  const type = (typed: string) => {
    // Digits and the marks people put between them, with a + only in front.
    setDoubt(null)
    const next = typed.replace(/[^\d\s()+.-]/g, '').replace(/(?!^)\+/g, '').slice(0, 24)
    const read = readPhone(next, country)
    // A whole number pasted or typed with its own code chooses the country too.
    if (read.valid && /^(\+|00)/.test(next.trim())) { setCountry(read.country); setText(read.national); setProblem(null) }
    else {
      setText(next)
      const wrong = phoneProblem(next, country)
      setProblem(wrong?.startsWith('Too long') || wrong?.startsWith('Choose') ? wrong : null)
    }
    keep(next, country)
  }
  const leave = () => {
    const read = readPhone(text, country)
    if (read.valid) { setText(read.national); setCountry(read.country) }
    setProblem(phoneProblem(text, country)); setDoubt(phoneDoubt(text, country))
  }
  const choose = (code: CountryCode) => {
    setCountry(code); setOpen(false)
    const read = readPhone(text, code)
    if (read.valid) setText(read.national)
    setProblem(phoneProblem(text, code)); setDoubt(phoneDoubt(text, code))
    keep(text, code)
    onEdit?.()
    input.current?.focus()
  }

  const show = () => {
    if (disabled) return
    const place = opener.current?.getBoundingClientRect()
    setUp(Boolean(place && window.innerHeight - place.bottom < 340 && place.top > window.innerHeight - place.bottom))
    setTerm(''); setActive(0); setOpen(true)
  }
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  useEffect(() => { list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }) }, [active, open])
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((i) => Math.min(i + 1, found.length - 1))
    else if (e.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0))
    else if (e.key === 'Enter') { if (found[active]) choose(found[active].code) }
    else if (e.key === 'Escape') { setOpen(false); opener.current?.focus() }
    else if (e.key === 'Tab') { setOpen(false); return }
    else return
    e.preventDefault(); e.stopPropagation()
  }

  return (
    <div className="reg-phone" ref={box}>
      <div className="reg-phone-row">
        <button type="button" ref={opener} className="reg-phone-code" disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
          aria-label={at ? `Country code: ${at.name}, ${at.dial}` : 'Choose the country code'} onClick={() => (open ? setOpen(false) : show())}>
          {at ? <><Flag code={at.code} /><span>{at.dial}</span></> : <><Globe size={18} aria-hidden="true" /><span>Code</span></>}
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        <input id={id} ref={input} className="reg-control" type="tel" inputMode="tel" autoComplete="off" value={text} disabled={disabled}
          placeholder={country ? exampleOf(country) : undefined} aria-label={`${label}, number`}
          aria-invalid={invalid || problem ? true : undefined} aria-describedby={[describedBy, problem || doubt ? `${id}-problem` : ''].filter(Boolean).join(' ') || undefined}
          onChange={(e) => type(e.target.value)} onBlur={leave} />
      </div>
      <input type="hidden" name={name} ref={sent} value={full} readOnly disabled={disabled} />
      {problem && !invalid && <p className="reg-error" id={`${id}-problem`} role="alert"><CircleAlert size={16} aria-hidden="true" />{problem}</p>}
      {doubt && !problem && !invalid && <p className="reg-help reg-phone-doubt" id={`${id}-problem`} role="status">{doubt}</p>}
      {open && (
        <div className={`reg-phone-list${up ? ' is-up' : ''}`} onKeyDown={onKey}>
          <label className="reg-phone-search">
            <Search size={16} aria-hidden="true" />
            <input autoFocus type="search" value={term} placeholder="Country or code" autoComplete="off" spellCheck={false}
              role="combobox" aria-label="Search countries" aria-expanded="true" aria-controls={listId} aria-activedescendant={found[active] ? `${listId}-${found[active].code}` : undefined}
              onChange={(e) => { e.stopPropagation(); setTerm(e.target.value); setActive(0) }} />
          </label>
          <ul role="listbox" id={listId} aria-label="Countries" ref={list}>
            {found.map((c, i) => (
              <li key={c.code} id={`${listId}-${c.code}`} role="option" aria-selected={c.code === country} className={i === active ? 'is-active' : undefined}
                onPointerMove={() => setActive(i)} onClick={() => choose(c.code)}>
                <Flag code={c.code} /><span>{c.name}</span><small>{c.dial}</small>
              </li>
            ))}
            {!found.length && <li className="reg-phone-none">No country matches. {countries.length} are listed by their English names.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
