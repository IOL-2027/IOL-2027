// What a registration for one person has of its own (the user, 1 Jan 2027). A jury member says at the top of Your details
// whether they bring an observer; Travel starts with whether they live in Thailand; and where there are two things to
// fill in (an arrival and a departure, or the jury member and their observer), two buttons over one wide form switch
// between them, instead of a list beside it.
import { ArrowRight, Check, CircleAlert, Clock, Lock, PencilLine, PlaneLanding, PlaneTakeoff, UserRound, Users } from 'lucide-react'
import type { DelegationData, Member } from './api'
import type { PortalRecord } from './portalData'
import { Card, longDate } from './ui'

const organisers = <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>

/** The step a jury member or volunteer fills in first, when a later one needs it. */
export function DetailsFirst({ text, onOpen }: { text: string; onOpen: () => void }) {
  return (
    <Card id="details-first" title="Your details come first" intro={text}>
      <button type="button" className="reg-btn reg-btn-primary" onClick={onOpen}>Go to Your details <ArrowRight size={18} aria-hidden="true" /></button>
    </Card>
  )
}

/**
 * "I am bringing an observer", saved as it is ticked. `locked` says why it can no longer change; `stray` is an observer
 * still entered after the box was unticked (possible on the pages before 1 Jan 2027).
 */
export function ObserverCard({ bringing, fee, locked, stray, onChange }: {
  bringing: boolean; fee: string; locked?: string; stray?: { name: string; onRemove: () => void }; onChange: (bringing: boolean) => void
}) {
  return (
    <Card id="self-observer" title="Observer" intro={`You may bring one observer, for example a family member, at ${fee}.`}>
      <label className="reg-check">
        <input type="checkbox" checked={bringing} disabled={Boolean(locked)} onChange={(e) => onChange(e.target.checked)} />
        <span>I am bringing an observer</span>
      </label>
      {stray && <p className="reg-aside reg-aside-warn"><CircleAlert size={18} aria-hidden="true" /><span>{stray.name} is still entered below as your observer. Tick the box to bring them, or <button type="button" className="reg-inline-btn" onClick={stray.onRemove}>remove their details</button>.</span></p>}
      {locked
        ? <p className="reg-hint reg-card-foot"><Lock size={14} aria-hidden="true" /> Locked, because {locked}. To change it, email the organisers at {organisers}.</p>
        : bringing && <p className="reg-hint reg-card-foot">Choose “Your observer” below to fill in their details. Room asks about their room, and Payment comes after it.</p>}
    </Card>
  )
}

/**
 * Whether each person lives in Thailand, saved as it is ticked. The organisers' pickup is from the airport only, so
 * someone who lives here comes on their own and has nothing else to fill in.
 */
export function ResidenceCard({ data, closed, onChange }: { data: DelegationData; closed: boolean; onChange: (member: Member, lives: boolean) => void }) {
  const alone = data.members.length === 1
  const all = data.members.every((m) => m.livesInThailand)
  return (
    <Card id="travel-residence" title={alone ? 'Do you live in Thailand?' : 'Do you, or your observer, live in Thailand?'}
      intro="The organisers meet people at the airport only. Anyone who lives in Thailand makes their own way to the hotel, so there is no arrival or departure to fill in.">
      <div className="reg-checks">
        {data.members.map((m) => (
          <label key={m.id} className="reg-check">
            <input type="checkbox" checked={Boolean(m.livesInThailand)} disabled={closed} onChange={(e) => onChange(m, e.target.checked)} />
            <span>{m.role === 'observer' ? `${m.displayName} currently lives in Thailand` : 'I currently live in Thailand'}</span>
          </label>
        ))}
      </div>
      {all && (
        <p className="reg-aside reg-aside-ok"><Check size={18} strokeWidth={3} aria-hidden="true" />
          <span>Nothing else to fill in here. Please make your own way to the hotel.</span>
        </p>
      )}
      {closed && <p className="reg-hint reg-card-foot">Travel closed on {longDate(data.event.travelDeadline)}. To change your answer now, email the organisers at {organisers}.</p>}
    </Card>
  )
}

/** The records of a step as large buttons side by side: where each stands, and which one is open below. */
export function RecordTabs({ label, records, currentId, unsaved, tabOf, onChoose }: {
  label: string; records: PortalRecord[]; currentId?: string; unsaved: (id: string) => boolean
  tabOf: (record: PortalRecord) => { icon: 'arrival' | 'departure' | 'self' | 'observer'; title: string; detail?: string; words: string }; onChoose: (id: string) => void
}) {
  const icons = { arrival: PlaneLanding, departure: PlaneTakeoff, self: UserRound, observer: Users }
  return (
    <div className="reg-record-tabs" role="group" aria-label={label}>
      {records.map((record) => {
        const { icon, title, detail, words } = tabOf(record)
        const Icon = icons[icon]
        const state = unsaved(record.id) ? 'unsaved' : record.status
        const Mark = state === 'complete' ? Check : state === 'unsaved' ? PencilLine : state === 'attention' ? CircleAlert : Clock
        return (
          <button key={record.id} type="button" className={`reg-record-tab is-${state}${record.id === currentId ? ' is-current' : ''}`} aria-pressed={record.id === currentId} onClick={() => onChoose(record.id)}>
            <Icon size={22} aria-hidden="true" />
            <span className="reg-record-tab-text">
              <strong>{title}</strong>
              {detail && <span>{detail}</span>}
              <small><Mark size={14} strokeWidth={state === 'complete' ? 3 : 2.2} aria-hidden="true" />{state === 'unsaved' ? 'Not saved yet' : record.issue ?? words}</small>
            </span>
          </button>
        )
      })}
    </div>
  )
}
