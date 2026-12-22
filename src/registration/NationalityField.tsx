// The passport's nationality, chosen from a list of countries (the user, 22 Dec 2026): typed freely it came as "Thai",
// "thai" and "Thailand". Something typed before the list, and not a country in it, is shown until one is chosen.
import { useMemo, useRef, useState } from 'react'
import { ChevronDown, CircleAlert } from 'lucide-react'
import { CountryList, Flag, opensUp } from './CountryList'
import { findNationalities, nationalityOf } from './identity'

export type NationalityProps = {
  id: string; name: string; value: string; label: string; disabled?: boolean; describedBy?: string; invalid?: boolean
  /** The country or territory this registration is for: first in the list. */
  home?: string
  onEdit?: () => void
}

export default function NationalityField({ id, name, value, label, disabled, describedBy, invalid, home, onEdit }: NationalityProps) {
  const own = useMemo(() => nationalityOf(home), [home])
  const [chosen, setChosen] = useState(() => nationalityOf(value)?.name ?? value)
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const sent = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const at = nationalityOf(chosen)
  const unknown = Boolean(chosen) && !at
  const choose = (next: string) => {
    setChosen(next); setOpen(false)
    // Set at once as well as in state, and announced: the passport number is checked against it.
    if (sent.current) { sent.current.value = next; sent.current.dispatchEvent(new Event('change', { bubbles: true })) }
    onEdit?.()
    opener.current?.focus()
  }
  return (
    <div className="reg-phone reg-nationality" ref={box}>
      <button type="button" id={id} ref={opener} className="reg-control reg-pick" disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${label}: ${at?.name ?? 'choose a country'}`} aria-invalid={invalid || unknown ? true : undefined} aria-describedby={[describedBy, unknown ? `${id}-problem` : ''].filter(Boolean).join(' ') || undefined}
        onClick={() => { if (!open) setUp(opensUp(opener.current)); setOpen(!open) }}>
        {at ? <><Flag code={at.code} /><span>{at.name}</span></> : <span>Choose…</span>}
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <input type="hidden" name={name} ref={sent} value={chosen} readOnly disabled={disabled} />
      {unknown && !invalid && <p className="reg-error" id={`${id}-problem`}><CircleAlert size={16} aria-hidden="true" />“{chosen}” is not a country in the list. Choose the country.</p>}
      {open && <CountryList find={findNationalities} first={own} current={at?.name} placeholder="Country or nationality" none="No country matches. Try its English name." up={up} within={box}
        onChoose={(c) => choose(c.name)} onClose={(back) => { setOpen(false); if (back) opener.current?.focus() }} />}
    </div>
  )
}
