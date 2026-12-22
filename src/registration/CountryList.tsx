// The list of countries with their flags and a search box, opened by the phone's country code and by the passport
// nationality (22 Dec 2026). Arrow keys, Enter and Escape work as in a dropdown.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { FileQuestionMark, Search } from 'lucide-react'
import { flagOf } from './flags'

export type ListedCountry = { code: string; name: string; note?: string }

export const Flag = ({ code }: { code: string }) => (code
  ? <img className="reg-flag" src={flagOf(code)} alt="" width={24} height={16} loading="lazy" decoding="async" />
  : <FileQuestionMark className="reg-flag-none" size={18} aria-hidden="true" />)

/** Whether a list opened by this button has more room above it than below. */
export const opensUp = (button: HTMLElement | null) => {
  const place = button?.getBoundingClientRect()
  return Boolean(place && window.innerHeight - place.bottom < 340 && place.top > window.innerHeight - place.bottom)
}

export function CountryList({ find, first, current, placeholder, none, up, within, onChoose, onClose }: {
  /** The countries that match what is typed; all of them for nothing typed. */
  find: (term: string) => ListedCountry[]
  /** Shown first while nothing is typed: the registration's own country. */
  first?: ListedCountry
  /** The name of the one chosen now. */
  current?: string
  placeholder: string
  none: string
  up: boolean
  /** The field around the list: a click outside it closes the list. */
  within: RefObject<HTMLElement | null>
  onChoose: (country: ListedCountry) => void
  /** `back`: closed with Escape, so the focus goes back to the button. */
  onClose: (back: boolean) => void
}) {
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const id = useId()
  const found = useMemo(() => {
    const matches = find(term)
    return term || !first ? matches : [first, ...matches.filter((c) => c.name !== first.name)]
  }, [find, term, first])

  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!within.current?.contains(e.target as Node)) close.current(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [within])
  useEffect(() => { list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }) }, [active])

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((i) => Math.min(i + 1, found.length - 1))
    else if (e.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0))
    else if (e.key === 'Enter') { if (found[active]) onChoose(found[active]) }
    else if (e.key === 'Escape') onClose(true)
    else if (e.key === 'Tab') { onClose(false); return }
    else return
    e.preventDefault(); e.stopPropagation()
  }

  return (
    <div className={`reg-phone-list${up ? ' is-up' : ''}`} onKeyDown={onKey}>
      <label className="reg-phone-search">
        <Search size={16} aria-hidden="true" />
        <input autoFocus type="search" value={term} placeholder={placeholder} autoComplete="off" spellCheck={false}
          role="combobox" aria-label="Search countries" aria-expanded="true" aria-controls={id} aria-activedescendant={found[active] ? `${id}-${active}` : undefined}
          onChange={(e) => { e.stopPropagation(); setTerm(e.target.value); setActive(0) }} />
      </label>
      <ul role="listbox" id={id} aria-label="Countries" ref={list}>
        {found.map((c, i) => (
          <li key={c.name} id={`${id}-${i}`} role="option" aria-selected={c.name === current} className={i === active ? 'is-active' : undefined}
            onPointerMove={() => setActive(i)} onClick={() => onChoose(c)}>
            <Flag code={c.code} /><span>{c.name}</span>{c.note && <small>{c.note}</small>}
          </li>
        ))}
        {!found.length && <li className="reg-phone-none">{none}</li>}
      </ul>
    </div>
  )
}
