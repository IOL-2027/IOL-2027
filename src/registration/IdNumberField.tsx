// The passport number, or the Thai ID card number once "Thai national" is ticked: checked as it is typed, and again when
// the tick or the nationality changes (the user, 22 Dec 2026).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react'
import { CircleAlert } from 'lucide-react'
import { numberDoubt, numberProblem, tidyNumber } from './identity'

export function IdNumberField({ id, name, value, disabled, describedBy, invalid }: {
  id: string; name: string; value: string; disabled?: boolean; describedBy?: string; invalid?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(value)
  const [thai, setThai] = useState(false)
  const [nationality, setNationality] = useState('')
  // Being typed: only what cannot be right however it goes on is said. The rest waits until the person leaves the field.
  const [typing, setTyping] = useState(false)
  // A passport number and a Thai ID card number are different numbers (recheck of 1 Dec 2026): each is kept aside while
  // the other shows, so ticking back brings it back.
  const other = useRef('')
  const now = useRef({ text, thai })
  useEffect(() => { now.current = { text, thai } })

  useLayoutEffect(() => {
    const form = input.current?.form
    if (!form) return
    const answers = () => {
      const country = form.elements.namedItem('Nationality (country)'), tick = form.elements.namedItem('Thai national')
      return { country: country instanceof HTMLInputElement ? country.value : '', thaiId: tick instanceof HTMLInputElement && tick.checked }
    }
    const read = () => {
      const { country, thaiId } = answers()
      setNationality(country)
      if (thaiId === now.current.thai) return
      const back = other.current
      other.current = now.current.text
      now.current = { text: back, thai: thaiId }
      setThai(thaiId); setText(back); setTyping(false)
      if (input.current) input.current.value = back
    }
    const start = answers()
    now.current.thai = start.thaiId
    setThai(start.thaiId); setNationality(start.country)
    form.addEventListener('change', read)
    return () => form.removeEventListener('change', read)
  }, [])

  // Small letters become capitals and Thai numerals become digits, with the cursor left where it was.
  const type = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target, at = el.selectionStart, tidy = tidyNumber(el.value)
    if (tidy !== el.value) { el.value = tidy; el.setSelectionRange(at, at) }
    setTyping(true); setText(tidy)
  }
  // The name beside it keeps its box on the same line: it leaves the same room below as this message takes.
  const measure = useCallback((note: HTMLParagraphElement | null) => {
    const row = note?.closest<HTMLElement>('.reg-grid')
    if (!note || !row) return
    const watch = new ResizeObserver(() => row.style.setProperty('--reg-below', `${note.offsetHeight + 8}px`))
    watch.observe(note)
    return () => { watch.disconnect(); row.style.removeProperty('--reg-below') }
  }, [])

  const problem = numberProblem(text, thai, typing)
  const doubt = !problem && !typing && !thai ? numberDoubt(text, nationality) : null
  const noteId = `${id}-problem`
  return <>
    <input id={id} ref={input} name={name} className="reg-control" type="text" inputMode={thai ? 'numeric' : 'text'} autoComplete="off" autoCapitalize="characters" spellCheck={false}
      value={text} disabled={disabled} aria-invalid={invalid || problem ? true : undefined} aria-describedby={[describedBy, problem || doubt ? noteId : ''].filter(Boolean).join(' ') || undefined}
      onChange={type}
      onBlur={() => { setTyping(false); setText((t) => t.trim()) }} />
    {problem && !invalid && <p className="reg-error" id={noteId} ref={measure} role="alert"><CircleAlert size={16} aria-hidden="true" />{problem}</p>}
    {doubt && !invalid && <p className="reg-doubt" id={noteId} ref={measure} role="status">{doubt}</p>}
  </>
}
