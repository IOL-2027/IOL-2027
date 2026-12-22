// The list beside the open record in People, Teams and Travel. People come team by team, each team folding away under
// its coloured heading; a save that changes someone's place slides the list to its new order; and each card has its own
// remove button (the user, 22 Dec 2026).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Trash2 } from 'lucide-react'
import type { PortalRecord } from './portalData'

type Props = {
  records: PortalRecord[]
  currentId?: string
  chip: (record: PortalRecord) => ReactNode
  /** The colour class of a group's heading and side line. */
  toneOf: (group: string) => string
  onChoose: (id: string) => void
  /** Left out for a record that cannot be removed here. */
  onRemove: (record: PortalRecord) => (() => void) | undefined
  busy: boolean
  /** Someone just added or saved: their group unfolds and the list scrolls to them. `n` tells one request from the next. */
  reveal: { id: string; n: number } | null
  /** A new record's temporary id once it is saved, so the list knows it is the same person. */
  savedFrom: Record<string, string>
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function RecordList({ records, currentId, chip, toneOf, onChoose, onRemove, busy, reveal, savedFrom }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [folded, setFolded] = useState<string[]>([])
  const last = useRef<{ order: string; tops: Map<string, number> }>({ order: '', tops: new Map() })

  const groups: { name?: string; records: PortalRecord[] }[] = []
  for (const record of records) {
    const group = groups[groups.length - 1]
    if (group && group.name === record.group) group.records.push(record)
    else groups.push({ name: record.group, records: [record] })
  }
  const order = groups.map((g) => `${g.name ?? ''}:${g.records.map((r) => savedFrom[r.id] ?? r.id).join()}`).join('|')

  // Where everything is, by its place in the page rather than on screen, so a slide still running does not count.
  const places = () => {
    const tops = new Map<string, number>()
    if (root.current?.offsetParent) for (const el of root.current.querySelectorAll<HTMLElement>('[data-slide]')) tops.set(el.dataset.slide!, el.offsetTop)
    return tops
  }
  // After a save (or a removal, or its Undo) the order may have changed: each card starts from where it was and slides
  // to its new place, and a new one fades in.
  useLayoutEffect(() => {
    const before = last.current
    const tops = places()
    last.current = { order, tops }
    if (!before.order || before.order === order || !before.tops.size || !tops.size || still()) return
    for (const el of root.current!.querySelectorAll<HTMLElement>('[data-slide]')) {
      const from = before.tops.get(el.dataset.slide!)
      const by = from === undefined ? 0 : from - tops.get(el.dataset.slide!)!
      if (from === undefined) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' })
      else if (by) {
        // The cards that travel furthest pass over the ones that only make room.
        el.style.zIndex = Math.abs(by) > 120 ? '2' : '1'
        el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.22, .8, .3, 1)' }).onfinish = () => { el.style.zIndex = '' }
      }
    }
  })

  useEffect(() => {
    if (!reveal) return
    const group = groups.find((g) => g.records.some((r) => r.id === reveal.id))
    const wasFolded = Boolean(group?.name && folded.includes(group.name))
    if (wasFolded) setFolded((f) => f.filter((name) => name !== group!.name))
    // Only the list scrolls, where it scrolls on its own: the page stays where the person is working.
    const timer = window.setTimeout(() => {
      const card = root.current?.querySelector<HTMLElement>(`[data-record="${reveal.id}"]`)
      const box = root.current?.closest<HTMLElement>('.reg-record-list')
      if (!card || !box || box.scrollHeight <= box.clientHeight) return
      const top = card.offsetTop + root.current!.offsetTop
      const to = top < box.scrollTop + 48 ? top - 48 : top + card.offsetHeight > box.scrollTop + box.clientHeight - 16 ? top + card.offsetHeight - box.clientHeight + 16 : null
      if (to !== null) box.scrollTo({ top: to, behavior: still() ? 'auto' : 'smooth' })
    }, wasFolded ? 340 : 0)
    return () => window.clearTimeout(timer)
  }, [reveal]) // eslint-disable-line react-hooks/exhaustive-deps

  const card = (record: PortalRecord) => {
    const remove = onRemove(record)
    return (
      <li key={record.id} data-record={record.id} data-slide={savedFrom[record.id] ?? record.id} className={remove ? 'has-remove' : undefined}>
        <button type="button" className={`reg-record${record.id === currentId ? ' is-current' : ''}`} aria-current={record.id === currentId ? 'true' : undefined} onClick={() => onChoose(record.id)}>
          <span className="reg-record-name"><strong>{record.label}</strong><small>{record.meta}</small></span>
          {chip(record)}
        </button>
        {remove && (
          <button type="button" className="reg-record-remove" title={`Remove ${record.label}`} disabled={busy} onClick={remove}>
            <Trash2 size={17} aria-hidden="true" /><span className="reg-visually-hidden">Remove {record.label}</span>
          </button>
        )}
      </li>
    )
  }

  return (
    <div className="reg-record-groups" ref={root}>
      {groups.map((group, i) => {
        if (!group.name) return <ul key={`list-${i}`}>{group.records.map(card)}</ul>
        const tone = toneOf(group.name)
        const shut = folded.includes(group.name)
        const id = `reg-group-${i}`
        return (
          <section key={group.name} className={`reg-in-group${tone}${shut ? ' is-folded' : ''}`} aria-label={group.name}>
            <button type="button" className={`reg-record-group${tone}`} data-slide={`group:${group.name}`} aria-expanded={!shut} aria-controls={id}
              onClick={() => setFolded((f) => (shut ? f.filter((name) => name !== group.name) : [...f, group.name!]))}>
              <span>{group.name}</span>
              <small>{group.records.length}<span className="reg-visually-hidden"> in this group</span></small>
              <ChevronDown size={18} aria-hidden="true" />
            </button>
            {/* `inert` keeps the keyboard and screen readers out of a folded group. */}
            <div className="reg-group-body" id={id} inert={shut} onTransitionEnd={(e) => { if (e.target === e.currentTarget) last.current.tops = places() }}>
              <ul>{group.records.map(card)}</ul>
            </div>
          </section>
        )
      })}
    </div>
  )
}
