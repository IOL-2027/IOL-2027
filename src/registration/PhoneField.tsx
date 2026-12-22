// A phone number in two parts (the user, 22 Dec 2026): the country, chosen from a list with flags, then the number.
// The form sends one value under the field's name, "+66812345678" (see phone.ts).
import { useMemo, useRef, useState } from 'react'
import { ChevronDown, CircleAlert, Globe } from 'lucide-react'
import { CountryList, Flag, opensUp } from './CountryList'
import { countries, countryNamed, countryOf, exampleOf, findCountries, phoneDoubt, phoneProblem, readPhone, splitPhone, type CountryCode } from './phone'

export type PhoneProps = {
  id: string; name: string; value: string; label: string; disabled?: boolean; describedBy?: string; invalid?: boolean
  /** The country or territory this registration is for: its code is chosen to begin with, and comes first in the list. */
  home?: string
  onEdit?: () => void
}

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
  const box = useRef<HTMLDivElement>(null)
  const sent = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const at = countryOf(country)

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

  return (
    <div className="reg-phone" ref={box}>
      <div className="reg-phone-row">
        <button type="button" ref={opener} className="reg-phone-code" disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
          aria-label={at ? `Country code: ${at.name}, ${at.dial}` : 'Choose the country code'} onClick={() => { if (!open) setUp(opensUp(opener.current)); setOpen(!open) }}>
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
      {doubt && !problem && !invalid && <p className="reg-doubt" id={`${id}-problem`} role="status">{doubt}</p>}
      {open && <CountryList find={findCountries} first={countryOf(own)} current={at?.name} placeholder="Country or code" none={`No country matches. ${countries.length} are listed by their English names.`} up={up} within={box}
        onChoose={(c) => choose(c.code as CountryCode)} onClose={(back) => { setOpen(false); if (back) opener.current?.focus() }} />}
    </div>
  )
}
