// "Unsaved changes" with a Save button, where "removed · Undo" shows (the user, 22 Dec 2026): a long form can be saved
// from anywhere in it. It is away while the Save button under the form is on the screen, and once closed it stays away
// until something else changes. After a save it says so for a moment.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, CircleAlert, X } from 'lucide-react'

export function SavePill({ count, text, error, busy, wanted, onSave }: {
  /** How many people, teams or trips have unsaved changes. */
  count: number
  text: string
  error: ReactNode
  busy: boolean
  /** False while the Save button under the form is in view, or a question is open. */
  wanted: boolean
  onSave: () => Promise<boolean>
}) {
  const [closedAt, setClosedAt] = useState(0)
  const [saved, setSaved] = useState(false)
  const timer = useRef(0)
  if (closedAt && count !== closedAt) setClosedAt(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const show = wanted && (saved || (count > 0 && !closedAt))
  // What it said stays while it fades away.
  const words = saved ? 'Saved' : typeof error === 'string' && error ? error : text
  const [last, setLast] = useState({ words, saved, failed: false })
  const failed = !saved && Boolean(error)
  if (show && (last.words !== words || last.saved !== saved || last.failed !== failed)) setLast({ words, saved, failed })
  const save = async () => {
    if (!await onSave()) return
    setSaved(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSaved(false), 2200)
  }
  return (
    <div className={`reg-toast reg-save-pill${show ? ' is-on' : ''}${last.failed ? ' has-error' : ''}`} inert={!show}>
      <span role="status">{last.saved && <Check size={16} strokeWidth={3} aria-hidden="true" />}{last.failed && <CircleAlert size={16} aria-hidden="true" />}<span>{last.words}</span></span>
      {!last.saved && <>
        <button type="button" className="reg-btn reg-btn-primary reg-btn-small" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="reg-pill-close" aria-label="Hide this message" onClick={() => setClosedAt(count)}><X size={18} aria-hidden="true" /></button>
      </>}
    </div>
  )
}
